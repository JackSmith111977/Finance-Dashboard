"""自选分组 CRUD、观测元信息 UPSERT 及 Decimal 选股查询引擎。"""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from typing import Literal, cast

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.exceptions import AppError, ConflictError, NotFoundError, ValidationAppError
from app.core.logging import log_event
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset, SyncState
from app.modules.market.helpers import (
    DEFAULT_USER_ID,
    DailyQuoteDTO,
    MetricValueDTO,
    asset_orm_to_summary,
    daily_quote_orm_to_dto,
    daily_quote_orm_to_record,
    daily_quote_record_to_dto,
    evaluate_alerts_for_context,
    extract_latest_day_intraday_bars,
    synthesize_virtual_today_from_spot,
    synthesize_virtual_today_record,
    user_meta_orm_to_dto,
)
from app.modules.market.models import DailyQuote
from app.modules.sync.executor import (
    evaluate_daily_sync_need,
    probe_market_latest_trade_date,
    singleflight,
    sync_asset_daily_quotes,
    sync_asset_valuation,
    warmup_batch_spot_cache,
)
from app.modules.watchlist.models import UserAssetMeta, Watchlist, WatchlistItem
from app.modules.watchlist.schemas import (
    UserAssetMetaDTO,
    UserAssetMetaUpdateRequest,
    WatchlistCreateRequest,
    WatchlistGroupDTO,
    WatchlistItemsAddResponse,
    WatchlistListResponse,
    WatchlistQueryRequest,
    WatchlistQueryResponse,
    WatchlistQueryRow,
    WatchlistUpdateRequest,
)
from app.plugins.metrics import MetricContext, metric_registry
from app.plugins.providers import akshare_provider, intraday_cache

logger = logging.getLogger("app.watchlist")
AssetTypeLiteral = Literal["STOCK", "ETF", "INDEX"]

BASE_QUOTE_NUMERIC_FIELDS: frozenset[str] = frozenset(
    {
        "close",
        "prev_close",
        "change_pct",
        "volume",
        "amount",
        "turnover_rate",
        "pe_ttm",
        "pb",
        "ps_ttm",
        "dividend_yield",
        "total_market_cap",
    }
)

FILTER_OP_CANONICAL: dict[str, str] = {
    "<": "lt",
    "lt": "lt",
    "<=": "lte",
    "lte": "lte",
    ">": "gt",
    "gt": "gt",
    ">=": "gte",
    "gte": "gte",
    "=": "eq",
    "==": "eq",
    "eq": "eq",
    "!=": "ne",
    "ne": "ne",
}


def _to_watchlist_dto(wl: Watchlist, item_count: int) -> WatchlistGroupDTO:
    return WatchlistGroupDTO(
        id=wl.id,
        name=wl.name,
        description=wl.description,
        is_default=wl.is_default,
        sort_order=wl.sort_order,
        item_count=item_count,
        created_at=wl.created_at,
        updated_at=wl.updated_at,
    )


def _get_user_watchlist_or_404(db: Session, watchlist_id: int, user_id: str) -> Watchlist:
    wl = db.scalar(
        select(Watchlist).where(Watchlist.id == watchlist_id, Watchlist.user_id == user_id)
    )
    if wl is None:
        raise NotFoundError(
            "WATCHLIST_NOT_FOUND",
            f"未找到指定自选分组：{watchlist_id}",
            detail={"watchlist_id": watchlist_id},
        )
    return wl


def list_watchlists(db: Session, *, user_id: str = DEFAULT_USER_ID) -> WatchlistListResponse:
    """按 sort_order ASC 列出当前用户全部分组及成员计数。"""
    groups = list(
        db.scalars(
            select(Watchlist)
            .where(Watchlist.user_id == user_id)
            .order_by(Watchlist.sort_order.asc(), Watchlist.id.asc())
        ).all()
    )
    counts_raw = db.execute(
        select(WatchlistItem.watchlist_id, func.count(WatchlistItem.asset_id))
        .where(WatchlistItem.user_id == user_id)
        .group_by(WatchlistItem.watchlist_id)
    ).all()
    count_map = {wid: int(cnt) for wid, cnt in counts_raw}
    return WatchlistListResponse(
        items=[_to_watchlist_dto(g, count_map.get(g.id, 0)) for g in groups]
    )


def create_watchlist(
    db: Session,
    payload: WatchlistCreateRequest,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> WatchlistGroupDTO:
    """创建新自选分组，同用户下重名返回 409 WATCHLIST_NAME_CONFLICT。"""
    clean_name = payload.name.strip()
    if not clean_name:
        raise ValidationAppError("VALIDATION_ERROR", "分组名称不能为空")

    dup = db.scalar(
        select(Watchlist).where(Watchlist.user_id == user_id, Watchlist.name == clean_name)
    )
    if dup is not None:
        raise ConflictError(
            "WATCHLIST_NAME_CONFLICT",
            f"自选分组名已存在：{clean_name}",
            detail={"name": clean_name},
        )

    max_order = db.scalar(
        select(func.coalesce(func.max(Watchlist.sort_order), -1)).where(
            Watchlist.user_id == user_id
        )
    )
    new_group = Watchlist(
        user_id=user_id,
        name=clean_name,
        description=payload.description,
        is_default=False,
        sort_order=int(max_order or 0) + 1,
    )
    db.add(new_group)
    db.commit()
    db.refresh(new_group)
    return _to_watchlist_dto(new_group, 0)


def update_watchlist(
    db: Session,
    watchlist_id: int,
    payload: WatchlistUpdateRequest,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> WatchlistGroupDTO:
    """局部更新分组名称、备注或默认分组标记。"""
    wl = _get_user_watchlist_or_404(db, watchlist_id, user_id)
    fields = payload.model_fields_set

    if "name" in fields and payload.name is not None:
        clean_name = payload.name.strip()
        if not clean_name:
            raise ValidationAppError("VALIDATION_ERROR", "分组名称不能为空")
        dup = db.scalar(
            select(Watchlist).where(
                Watchlist.user_id == user_id,
                Watchlist.name == clean_name,
                Watchlist.id != watchlist_id,
            )
        )
        if dup is not None:
            raise ConflictError(
                "WATCHLIST_NAME_CONFLICT",
                f"自选分组名已存在：{clean_name}",
                detail={"name": clean_name},
            )
        wl.name = clean_name

    if "description" in fields:
        wl.description = payload.description

    if "is_default" in fields and payload.is_default is not None:
        if payload.is_default:
            other_defaults = list(
                db.scalars(
                    select(Watchlist).where(
                        Watchlist.user_id == user_id,
                        Watchlist.is_default.is_(True),
                        Watchlist.id != watchlist_id,
                    )
                ).all()
            )
            for other in other_defaults:
                other.is_default = False
            db.flush()
        wl.is_default = payload.is_default

    db.commit()
    db.refresh(wl)
    cnt = (
        db.scalar(
            select(func.count(WatchlistItem.asset_id)).where(
                WatchlistItem.watchlist_id == watchlist_id
            )
        )
        or 0
    )
    return _to_watchlist_dto(wl, int(cnt))


def delete_watchlist(
    db: Session,
    watchlist_id: int,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> None:
    """删除自选分组并级联解除关联关系，保留 user_asset_meta；保护默认分组。"""
    wl = _get_user_watchlist_or_404(db, watchlist_id, user_id)
    if wl.is_default:
        raise AppError(
            "DEFAULT_WATCHLIST_PROTECTED",
            "默认自选分组受保护，不能直接删除",
            status_code=400,
            detail={"watchlist_id": watchlist_id},
        )
    db.execute(delete(WatchlistItem).where(WatchlistItem.watchlist_id == watchlist_id))
    db.delete(wl)
    db.commit()


def reorder_watchlists(
    db: Session,
    ordered_ids: list[int],
    *,
    user_id: str = DEFAULT_USER_ID,
) -> None:
    """按提交顺序批量更新自选分组 sort_order。"""
    groups = {
        g.id: g for g in db.scalars(select(Watchlist).where(Watchlist.user_id == user_id)).all()
    }
    for idx, wid in enumerate(ordered_ids):
        if wid in groups:
            groups[wid].sort_order = idx
    db.commit()


def add_watchlist_items(
    db: Session,
    watchlist_id: int,
    asset_ids: list[str],
    *,
    user_id: str = DEFAULT_USER_ID,
) -> WatchlistItemsAddResponse:
    """向分组幂等批量加入标的，校验标的与分组均存在。"""
    _get_user_watchlist_or_404(db, watchlist_id, user_id)
    dedup_ids = list(dict.fromkeys(aid.strip() for aid in asset_ids if aid.strip()))
    if not dedup_ids:
        return WatchlistItemsAddResponse(added_count=0, skipped_count=0)

    existing_assets = set(
        db.scalars(select(Asset.asset_id).where(Asset.asset_id.in_(dedup_ids))).all()
    )
    missing = [aid for aid in dedup_ids if aid not in existing_assets]
    if missing:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"部分标的未收录：{', '.join(missing)}",
            detail={"missing_asset_ids": missing},
        )

    existing_in_group = set(
        db.scalars(
            select(WatchlistItem.asset_id).where(
                WatchlistItem.watchlist_id == watchlist_id,
                WatchlistItem.asset_id.in_(dedup_ids),
            )
        ).all()
    )
    max_order = db.scalar(
        select(func.coalesce(func.max(WatchlistItem.sort_order), -1)).where(
            WatchlistItem.watchlist_id == watchlist_id
        )
    )
    next_order = int(max_order or 0) + 1

    added = 0
    skipped = 0
    for aid in dedup_ids:
        if aid in existing_in_group:
            skipped += 1
            continue
        db.add(
            WatchlistItem(
                watchlist_id=watchlist_id,
                asset_id=aid,
                user_id=user_id,
                sort_order=next_order,
            )
        )
        next_order += 1
        added += 1

    db.commit()
    return WatchlistItemsAddResponse(added_count=added, skipped_count=skipped)


def remove_watchlist_item(
    db: Session,
    watchlist_id: int,
    asset_id: str,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> None:
    """仅移除分组内的标的关联，保留 user_asset_meta。"""
    _get_user_watchlist_or_404(db, watchlist_id, user_id)
    db.execute(
        delete(WatchlistItem).where(
            WatchlistItem.watchlist_id == watchlist_id,
            WatchlistItem.asset_id == asset_id,
            WatchlistItem.user_id == user_id,
        )
    )
    db.commit()


def reorder_watchlist_items(
    db: Session,
    watchlist_id: int,
    ordered_asset_ids: list[str],
    *,
    user_id: str = DEFAULT_USER_ID,
) -> None:
    """重写指定分组内标的 sort_order 顺序。"""
    _get_user_watchlist_or_404(db, watchlist_id, user_id)
    items = {
        it.asset_id: it
        for it in db.scalars(
            select(WatchlistItem).where(WatchlistItem.watchlist_id == watchlist_id)
        ).all()
    }
    for idx, aid in enumerate(ordered_asset_ids):
        if aid in items:
            items[aid].sort_order = idx
    db.commit()


def upsert_user_asset_meta(
    db: Session,
    asset_id: str,
    payload: UserAssetMetaUpdateRequest,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> UserAssetMetaDTO:
    """局部 UPSERT 标的自定义标签、备忘、目标价及预警规则（显式传 null 即清空）。"""
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    fields = payload.model_fields_set
    meta = db.get(UserAssetMeta, (user_id, asset_id))
    if meta is None:
        meta = UserAssetMeta(
            user_id=user_id,
            asset_id=asset_id,
            tags=[],
            alert_rules=[],
            price_levels=[],
        )
        db.add(meta)

    if "tags" in fields:
        meta.tags = [t.model_dump() for t in payload.tags] if payload.tags is not None else []
    if "note" in fields:
        meta.note = payload.note
    if "target_buy_price" in fields:
        meta.target_buy_price = payload.target_buy_price
    if "target_sell_price" in fields:
        meta.target_sell_price = payload.target_sell_price
    if "alert_rules" in fields:
        meta.alert_rules = list(payload.alert_rules) if payload.alert_rules is not None else []
    if "price_levels" in fields:
        if payload.price_levels is None:
            meta.price_levels = []
        else:
            serialized_levels: list[dict[str, str]] = []
            for idx, lvl in enumerate(payload.price_levels):
                lvl_id = (lvl.id or "").strip() or f"lvl_{idx + 1}"
                serialized_levels.append(
                    {
                        "id": lvl_id[:64],
                        "price": f"{lvl.price:.4f}",
                        "label": lvl.label.strip()[:32],
                        "kind": lvl.kind,
                        "color": lvl.color.strip()[:32] or "#3b82f6",
                    }
                )
            meta.price_levels = serialized_levels

    db.commit()
    db.refresh(meta)
    return user_meta_orm_to_dto(meta)


def _parse_validated_filters(
    payload: WatchlistQueryRequest,
) -> list[tuple[str, str, Decimal]]:
    parsed: list[tuple[str, str, Decimal]] = []
    for rule in payload.filters:
        canonical_op = FILTER_OP_CANONICAL.get(rule.op.strip().lower())
        if canonical_op is None:
            raise ValidationAppError(
                "INVALID_FILTER_OP",
                f"不支持的筛选操作符：{rule.op}",
                detail={"metric": rule.metric, "op": rule.op},
            )
        if (
            rule.metric not in BASE_QUOTE_NUMERIC_FIELDS
            and metric_registry.get(rule.metric) is None
        ):
            raise ValidationAppError(
                "INVALID_FILTER_OP",
                f"未知的筛选指标：{rule.metric}",
                detail={"metric": rule.metric},
            )
        try:
            threshold = Decimal(str(rule.value))
        except (InvalidOperation, ValueError) as exc:
            raise ValidationAppError(
                "INVALID_FILTER_OP",
                f"非法的定点数筛选阈值：{rule.value}",
                detail={"metric": rule.metric, "value": str(rule.value)},
            ) from exc
        parsed.append((rule.metric, canonical_op, threshold))
    return parsed


def _compare_decimal(actual: Decimal | None, op: str, threshold: Decimal) -> bool:
    if actual is None:
        return False
    if op == "lt":
        return actual < threshold
    if op == "lte":
        return actual <= threshold
    if op == "gt":
        return actual > threshold
    if op == "gte":
        return actual >= threshold
    if op == "eq":
        return actual == threshold
    return actual != threshold


def _resolve_field_decimal(
    field: str,
    quote_dto: DailyQuoteDTO | None,
    metrics: dict[str, MetricValueDTO],
) -> Decimal | None:
    if field in BASE_QUOTE_NUMERIC_FIELDS:
        if quote_dto is None:
            return None
        raw = getattr(quote_dto, field, None)
        return raw if isinstance(raw, Decimal) else None
    item = metrics.get(field)
    return item.value if item is not None else None


def _schedule_watchlist_daily_sync(asset_id: str) -> None:
    """后台异步单飞补齐单只自选标的日线与估值，避免阻塞自选列表查询。"""

    def _run() -> None:
        with SessionLocal() as bg_db:
            synced = sync_asset_daily_quotes(bg_db, akshare_provider, asset_id, force=False)
            if synced > 0:
                sync_asset_valuation(bg_db, akshare_provider, asset_id, force=False)

    singleflight.submit_dedup((asset_id, "DAILY_QUOTE"), _run)


def _schedule_watchlist_intraday_warmup(
    asset_id: str,
    asset_type: AssetTypeLiteral,
    pre_close: Decimal | None,
) -> None:
    """后台异步单飞预热单只标的分时缩略缓存；上游失败时写入短空缓存防止轮询死循环。"""
    cache_key = f"{asset_id}:{asset_type}"

    def _run() -> None:
        if intraday_cache.get(cache_key) is not None:
            return
        try:
            akshare_provider.fetch_intraday(
                asset_id,
                asset_type=asset_type,
                pre_close=pre_close,
                use_cache=True,
            )
        except Exception as exc:  # noqa: BLE001
            intraday_cache.set(cache_key, [], ttl_sec=60)
            log_event(
                logger,
                logging.WARNING,
                "sync.intraday.warmup_failed",
                f"自选分时缩略预热失败，写入空缓存降级: {asset_id} ({exc})",
                asset_id=asset_id,
                asset_type=asset_type,
            )

    singleflight.submit_dedup((asset_id, "INTRADAY"), _run)


def query_watchlist(
    db: Session,
    payload: WatchlistQueryRequest,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> WatchlistQueryResponse:
    """统一执行分组并集、标签过滤、Decimal 指标计算/筛选与 NULL 置底排序。"""
    validated_filters = _parse_validated_filters(payload)

    if payload.watchlist_id is not None:
        _get_user_watchlist_or_404(db, payload.watchlist_id, user_id)
        item_rows = db.execute(
            select(WatchlistItem.asset_id, WatchlistItem.sort_order)
            .where(
                WatchlistItem.watchlist_id == payload.watchlist_id,
                WatchlistItem.user_id == user_id,
            )
            .order_by(WatchlistItem.sort_order.asc(), WatchlistItem.asset_id.asc())
        ).all()
        ordered_asset_pairs = [(aid, int(order)) for aid, order in item_rows]
    else:
        raw_pairs = db.execute(
            select(
                WatchlistItem.asset_id,
                func.min(WatchlistItem.sort_order).label("min_order"),
            )
            .where(WatchlistItem.user_id == user_id)
            .group_by(WatchlistItem.asset_id)
            .order_by(func.min(WatchlistItem.sort_order).asc(), WatchlistItem.asset_id.asc())
        ).all()
        ordered_asset_pairs = [(aid, int(order)) for aid, order in raw_pairs]

    if not ordered_asset_pairs:
        return WatchlistQueryResponse(
            items=[],
            total=0,
            freshness=FreshnessMeta(
                source_mode="EOD", as_of=None, is_stale=False, sync_status="READY"
            ),
        )

    asset_ids = [aid for aid, _ in ordered_asset_pairs]
    sort_order_map = dict(ordered_asset_pairs)

    assets_map = {
        a.asset_id: a for a in db.scalars(select(Asset).where(Asset.asset_id.in_(asset_ids))).all()
    }
    metas_map = {
        m.asset_id: m
        for m in db.scalars(
            select(UserAssetMeta).where(
                UserAssetMeta.user_id == user_id,
                UserAssetMeta.asset_id.in_(asset_ids),
            )
        ).all()
    }

    requested_metrics = list(payload.metrics)
    needed_metrics: list[str] = list(dict.fromkeys(requested_metrics))
    for metric_name, _, _ in validated_filters:
        if metric_name not in BASE_QUOTE_NUMERIC_FIELDS and metric_name not in needed_metrics:
            needed_metrics.append(metric_name)
    if (
        payload.sort_by != "sort_order"
        and payload.sort_by not in BASE_QUOTE_NUMERIC_FIELDS
        and metric_registry.get(payload.sort_by) is not None
        and payload.sort_by not in needed_metrics
    ):
        needed_metrics.append(payload.sort_by)

    filter_asset_types = {t.upper() for t in payload.asset_types} if payload.asset_types else None
    filter_tags = {t.strip() for t in payload.tags if t.strip()} if payload.tags else None

    now = datetime.now(UTC)
    latest_market_date: date | None = (
        probe_market_latest_trade_date(akshare_provider) if settings.enable_live_sync else None
    )
    sync_state_map: dict[str, SyncState] = (
        {
            s.target_key: s
            for s in db.scalars(
                select(SyncState).where(
                    SyncState.target_key.in_(asset_ids),
                    SyncState.data_type == "DAILY_QUOTE",
                )
            ).all()
        }
        if settings.enable_live_sync
        else {}
    )

    rows_with_order: list[tuple[WatchlistQueryRow, int, dict[str, MetricValueDTO]]] = []
    latest_date: date | None = None
    latest_as_of_time: datetime | None = None
    has_sparkline = False
    has_virtual_today = False
    has_background_sync = False

    filtered_candidates: list[tuple[str, Asset, UserAssetMetaDTO]] = []
    for aid in asset_ids:
        asset = assets_map.get(aid)
        if asset is None:
            continue
        if filter_asset_types and asset.asset_type.upper() not in filter_asset_types:
            continue

        user_meta_dto = user_meta_orm_to_dto(metas_map.get(aid))
        if filter_tags:
            asset_tag_labels = {t.label for t in user_meta_dto.tags}
            if not (asset_tag_labels & filter_tags):
                continue
        filtered_candidates.append((aid, asset, user_meta_dto))

    candidate_ids = [aid for aid, _, _ in filtered_candidates]
    quotes_by_asset: dict[str, list[DailyQuote]] = {aid: [] for aid in candidate_ids}
    if candidate_ids:
        for q in db.scalars(
            select(DailyQuote)
            .where(DailyQuote.asset_id.in_(candidate_ids))
            .order_by(DailyQuote.asset_id.asc(), DailyQuote.trade_date.asc())
        ).all():
            quotes_by_asset[q.asset_id].append(q)

    spot_specs: list[tuple[str, AssetTypeLiteral]] = [
        (aid, cast(AssetTypeLiteral, asset.asset_type))
        for aid, asset, _ in filtered_candidates
        if asset.asset_type in {"STOCK", "ETF", "INDEX"}
    ]
    spot_map: dict[str, dict[str, object]] = {}
    if settings.enable_live_sync and spot_specs:
        spot_map = warmup_batch_spot_cache(spot_specs, wait_timeout_sec=2.5)
    else:
        for aid, _ in spot_specs:
            cached_spot = intraday_cache.get(f"SPOT:{aid}")
            if cached_spot:
                spot_map[aid] = dict(cached_spot[0])

    for aid, asset, user_meta_dto in filtered_candidates:
        quotes = quotes_by_asset.get(aid, [])
        if quotes:
            if latest_date is None or quotes[-1].trade_date > latest_date:
                latest_date = quotes[-1].trade_date

        if settings.enable_live_sync and asset.asset_type in {"STOCK", "ETF", "INDEX"}:
            daily_state = sync_state_map.get(aid)
            daily_decision = evaluate_daily_sync_need(
                aid,
                latest_quote_date=quotes[-1].trade_date if quotes else None,
                latest_market_date=latest_market_date,
                state=daily_state,
                now=now,
            )
            if daily_decision == "RUNNING":
                has_background_sync = True
            elif daily_decision == "SHOULD_SYNC":
                _schedule_watchlist_daily_sync(aid)
                has_background_sync = True

        prev_quote = quotes[-2] if len(quotes) >= 2 else None
        base_quote_dto = (
            daily_quote_orm_to_dto(quotes[-1], prev_quote=prev_quote) if quotes else None
        )

        cached_intraday = intraday_cache.get(f"{aid}:{asset.asset_type}")
        if (
            cached_intraday is None
            and settings.enable_live_sync
            and asset.asset_type in {"STOCK", "ETF", "INDEX"}
        ):
            pre_close_val = (
                (base_quote_dto.prev_close or base_quote_dto.close)
                if base_quote_dto is not None
                else None
            )
            _schedule_watchlist_intraday_warmup(
                aid,
                cast(AssetTypeLiteral, asset.asset_type),
                pre_close_val,
            )
            has_background_sync = True

        records = [daily_quote_orm_to_record(q) for q in quotes]
        quote_dto = base_quote_dto
        latest_db_quote = quotes[-1] if quotes else None
        virtual_today = synthesize_virtual_today_from_spot(
            spot_map.get(aid), latest_db_quote
        ) or synthesize_virtual_today_record(cached_intraday, latest_db_quote)
        if virtual_today is not None:
            virtual_rec, bar_utc = virtual_today
            records.append(virtual_rec)
            quote_dto = daily_quote_record_to_dto(virtual_rec)
            has_virtual_today = True
            if latest_date is None or virtual_rec.trade_date > latest_date:
                latest_date = virtual_rec.trade_date
            if bar_utc is not None and (latest_as_of_time is None or bar_utc > latest_as_of_time):
                latest_as_of_time = bar_utc

        ctx = MetricContext(
            asset_id=aid,
            asset_type=asset.asset_type,
            quotes_asc=records,
            target_buy_price=user_meta_dto.target_buy_price,
            target_sell_price=user_meta_dto.target_sell_price,
        )

        computed_raw = (
            metric_registry.compute_metrics(ctx, needed_metrics) if needed_metrics else {}
        )
        all_metrics_map = {
            mid: MetricValueDTO(value=res.value, zone=res.zone) for mid, res in computed_raw.items()
        }
        triggered_alerts = evaluate_alerts_for_context(ctx, user_meta_dto.alert_rules)

        if payload.only_triggered_alerts and not any(
            a.status == "TRIGGERED" for a in triggered_alerts
        ):
            continue

        if any(
            not _compare_decimal(
                _resolve_field_decimal(m_name, quote_dto, all_metrics_map),
                op,
                threshold,
            )
            for m_name, op, threshold in validated_filters
        ):
            continue

        sparkline_out: list[Decimal] | None = None
        if payload.include_intraday:
            if cached_intraday is not None:
                today_bars = extract_latest_day_intraday_bars(cached_intraday)
                if today_bars:
                    has_sparkline = True
                sparkline_out = [
                    Decimal(str(b["price"])) for b in today_bars if b.get("price") is not None
                ]
            elif settings.enable_live_sync and asset.asset_type in {"STOCK", "ETF", "INDEX"}:
                sparkline_out = None
            else:
                sparkline_out = []

        visible_metrics = {
            mid: all_metrics_map[mid] for mid in requested_metrics if mid in all_metrics_map
        }
        row = WatchlistQueryRow(
            asset=asset_orm_to_summary(asset),
            quote=quote_dto,
            meta=user_meta_dto,
            sparkline=sparkline_out,
            metrics=visible_metrics,
            triggered_alerts=triggered_alerts,
        )
        rows_with_order.append((row, sort_order_map[aid], all_metrics_map))

    reverse_sort: bool = payload.sort_order == "desc"
    sort_by = payload.sort_by

    if sort_by == "sort_order":
        rows_with_order.sort(key=lambda item: item[1], reverse=reverse_sort)
        sorted_rows = [item[0] for item in rows_with_order]
    else:
        non_null_items: list[tuple[Decimal, WatchlistQueryRow]] = []
        null_items: list[WatchlistQueryRow] = []
        for row, _, all_metrics in rows_with_order:
            sort_val = _resolve_field_decimal(sort_by, row.quote, all_metrics)
            if sort_val is None:
                null_items.append(row)
            else:
                non_null_items.append((sort_val, row))
        non_null_items.sort(key=lambda pair: pair[0], reverse=reverse_sort)
        sorted_rows = [pair[1] for pair in non_null_items] + null_items

    source_mode = "INTRADAY_CACHE" if (has_virtual_today or has_sparkline) else "EOD"
    freshness = (
        FreshnessMeta(
            source_mode=source_mode,
            as_of=latest_date,
            as_of_time=latest_as_of_time,
            is_stale=False,
            sync_status="SYNCING",
            retry_after_sec=2,
        )
        if has_background_sync
        else FreshnessMeta(
            source_mode=source_mode,
            as_of=latest_date,
            as_of_time=latest_as_of_time,
            is_stale=False,
            sync_status="READY",
        )
    )
    return WatchlistQueryResponse(
        items=sorted_rows,
        total=len(sorted_rows),
        freshness=freshness,
    )
