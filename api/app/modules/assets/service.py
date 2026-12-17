"""标的搜索与详情聚合业务逻辑层。"""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Literal, cast

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.exceptions import NotFoundError
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset, SyncState
from app.modules.assets.schemas import (
    AssetDetailMeta,
    AssetDetailResponse,
    AssetPeersResponse,
    AssetSearchItem,
    AssetSearchResponse,
    EtfProfileDTO,
    OrderBookLevelDTO,
    RealtimeSnapshotDTO,
)
from app.modules.market.helpers import (
    DEFAULT_USER_ID,
    MetricValueDTO,
    asset_orm_to_summary,
    daily_quote_orm_to_dto,
    daily_quote_orm_to_record,
    daily_quote_record_to_dto,
    evaluate_alerts_for_context,
    synthesize_virtual_today_from_spot,
    synthesize_virtual_today_record,
    user_meta_orm_to_dto,
)
from app.modules.market.models import DailyQuote
from app.modules.sync.executor import (
    AssetTypeLiteral,
    evaluate_daily_sync_need,
    get_l2_cooldown_remaining_sec,
    probe_market_latest_trade_date,
    schedule_asset_daily_sync,
    singleflight,
    sync_asset_daily_quotes,
    sync_asset_valuation,
    warmup_batch_spot_cache,
    warmup_intraday_cache,
)
from app.modules.watchlist.models import UserAssetMeta, Watchlist, WatchlistItem
from app.plugins.metrics import MetricContext, metric_registry
from app.plugins.providers import akshare_provider, intraday_cache
from app.plugins.providers.etf_constituents import fetch_etf_profile_map
from app.plugins.providers.normalizers import to_decimal

CORE_DEFAULT_SEARCH_IDS: tuple[str, ...] = (
    "000001.SSE",
    "399001.SZSE",
    "399006.SZSE",
    "000300.SSE",
    "000905.SSE",
    "600519.SSE",
    "510300.SSE",
)


def search_assets(
    db: Session,
    *,
    q: str = "",
    asset_types: list[str] | None = None,
    include_inactive: bool = False,
    limit: int = 20,
    offset: int = 0,
    user_id: str = DEFAULT_USER_ID,
) -> AssetSearchResponse:
    """检索本地 market.assets：有关键字时匹配代码/名称/拼音，空关键字按自选优先返回稳定分页清单。"""
    clean_q = q.strip()
    conditions = []
    if clean_q:
        pattern = f"%{clean_q}%"
        conditions.append(
            or_(
                Asset.symbol.ilike(pattern),
                Asset.name.ilike(pattern),
                Asset.pinyin.ilike(pattern),
            )
        )
    if asset_types:
        conditions.append(Asset.asset_type.in_(asset_types))
    if not include_inactive:
        conditions.append(Asset.is_active.is_(True))

    total = db.scalar(select(func.count()).select_from(Asset).where(*conditions)) or 0
    if clean_q:
        stmt = (
            select(Asset)
            .where(*conditions)
            .order_by(Asset.symbol.asc(), Asset.asset_id.asc())
            .offset(offset)
            .limit(limit)
        )
    else:
        watched_subq = (
            select(WatchlistItem.asset_id).where(WatchlistItem.user_id == user_id).distinct()
        )
        priority_expr = case(
            (Asset.asset_id.in_(watched_subq), 0),
            (Asset.asset_id.in_(CORE_DEFAULT_SEARCH_IDS), 1),
            else_=2,
        )
        stmt = (
            select(Asset)
            .where(*conditions)
            .order_by(priority_expr.asc(), Asset.symbol.asc(), Asset.asset_id.asc())
            .offset(offset)
            .limit(limit)
        )
    rows = list(db.scalars(stmt).all())

    asset_ids = [a.asset_id for a in rows]
    in_any_set: set[str] = set()
    in_default_set: set[str] = set()
    if asset_ids:
        watch_rows = db.execute(
            select(WatchlistItem.asset_id, Watchlist.is_default)
            .join(Watchlist, Watchlist.id == WatchlistItem.watchlist_id)
            .where(
                WatchlistItem.user_id == user_id,
                Watchlist.user_id == user_id,
                WatchlistItem.asset_id.in_(asset_ids),
            )
        ).all()
        for aid, is_def in watch_rows:
            in_any_set.add(aid)
            if is_def:
                in_default_set.add(aid)

    items = [
        AssetSearchItem(
            **asset_orm_to_summary(asset).model_dump(),
            in_default_watchlist=asset.asset_id in in_default_set,
            in_any_watchlist=asset.asset_id in in_any_set,
        )
        for asset in rows
    ]
    has_more = (offset + len(items)) < int(total)
    return AssetSearchResponse(items=items, total=int(total), has_more=has_more)


def _build_realtime_snapshot(
    spot_data: dict[str, Any] | None,
    asset_type: str,
    latest_db_quote: DailyQuote | None,
) -> RealtimeSnapshotDTO | None:
    """将 SPOT 内存快照归一化为分钟级五档盘口与盘面指标视图模型。"""
    db_circ_mv = latest_db_quote.circulating_market_cap if latest_db_quote is not None else None
    if spot_data is None:
        if db_circ_mv is None:
            return None
        return RealtimeSnapshotDTO(circulating_market_cap=db_circ_mv)

    is_index = asset_type == "INDEX"
    is_etf = asset_type == "ETF"

    def _convert_levels(raw_levels: Any) -> list[OrderBookLevelDTO]:
        if is_index or not isinstance(raw_levels, list):
            return []
        items: list[OrderBookLevelDTO] = []
        for entry in raw_levels:
            if not isinstance(entry, dict):
                continue
            px = to_decimal(entry.get("price"))
            vol = entry.get("volume")
            if px is None or vol is None:
                continue
            try:
                vol_int = int(vol)
            except (TypeError, ValueError):
                continue
            if px > Decimal("0") and vol_int > 0:
                items.append(OrderBookLevelDTO(price=px, volume=vol_int))
        return items

    circ_mv = to_decimal(spot_data.get("circulating_market_cap"))
    if circ_mv is None:
        circ_mv = db_circ_mv

    as_of_raw = spot_data.get("timestamp")
    as_of_time = str(as_of_raw) if as_of_raw else None

    return RealtimeSnapshotDTO(
        as_of_time=as_of_time,
        bids=_convert_levels(spot_data.get("bids")),
        asks=_convert_levels(spot_data.get("asks")),
        bid_ask_ratio=None if is_index else to_decimal(spot_data.get("bid_ask_ratio")),
        bid_ask_diff=(
            None
            if is_index or spot_data.get("bid_ask_diff") is None
            else int(spot_data["bid_ask_diff"])
        ),
        outer_vol=(
            None if is_index or spot_data.get("outer_vol") is None else int(spot_data["outer_vol"])
        ),
        inner_vol=(
            None if is_index or spot_data.get("inner_vol") is None else int(spot_data["inner_vol"])
        ),
        volume_ratio=None if is_index else to_decimal(spot_data.get("volume_ratio")),
        amplitude=to_decimal(spot_data.get("amplitude")),
        limit_up=None if is_index else to_decimal(spot_data.get("limit_up")),
        limit_down=None if is_index else to_decimal(spot_data.get("limit_down")),
        circulating_market_cap=circ_mv,
        iopv=to_decimal(spot_data.get("iopv")) if is_etf else None,
        premium_rate=to_decimal(spot_data.get("premium_rate")) if is_etf else None,
        fund_shares=to_decimal(spot_data.get("fund_shares")) if is_etf else None,
        fund_scale=to_decimal(spot_data.get("fund_scale")) if is_etf else None,
    )


def list_asset_peers(
    db: Session,
    *,
    asset_id: str,
    limit: int = 8,
) -> AssetPeersResponse:
    """检索同行业（industry_name）同类型的本地同行标的清单，优先按最新总市值降序排列。"""
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    industry_name = asset.industry_name.strip() if asset.industry_name else None
    if not industry_name:
        return AssetPeersResponse(asset_id=asset_id, industry_name=None, items=[])

    ranked_sq = (
        select(
            DailyQuote.asset_id.label("dq_asset_id"),
            DailyQuote.total_market_cap.label("total_market_cap"),
            func.row_number()
            .over(
                partition_by=DailyQuote.asset_id,
                order_by=DailyQuote.trade_date.desc(),
            )
            .label("rn"),
        )
        .select_from(DailyQuote)
        .subquery()
    )
    latest_mv_sq = (
        select(
            ranked_sq.c.dq_asset_id,
            ranked_sq.c.total_market_cap,
        )
        .where(ranked_sq.c.rn == 1)
        .subquery()
    )

    stmt = (
        select(Asset)
        .outerjoin(latest_mv_sq, latest_mv_sq.c.dq_asset_id == Asset.asset_id)
        .where(
            Asset.industry_name == industry_name,
            Asset.asset_type == asset.asset_type,
            Asset.is_active.is_(True),
            Asset.asset_id != asset_id,
        )
        .order_by(
            func.coalesce(latest_mv_sq.c.total_market_cap, Decimal("-1")).desc(),
            Asset.symbol.asc(),
        )
        .limit(limit)
    )
    peers = list(db.scalars(stmt).all())
    return AssetPeersResponse(
        asset_id=asset_id,
        industry_name=industry_name,
        items=[asset_orm_to_summary(p) for p in peers],
    )


def get_asset_detail(
    db: Session,
    *,
    asset_id: str,
    valuation_window: Literal["3Y", "5Y", "10Y", "ALL"] = "5Y",
    user_id: str = DEFAULT_USER_ID,
) -> AssetDetailResponse:
    """加载单只标的基础信息、日线衍生指标、自选隶属与命中预警。"""
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    quotes = list(
        db.scalars(
            select(DailyQuote)
            .where(DailyQuote.asset_id == asset_id)
            .order_by(DailyQuote.trade_date.asc())
        ).all()
    )
    daily_state = db.get(SyncState, (asset_id, "DAILY_QUOTE"))
    cooldown_remaining = get_l2_cooldown_remaining_sec(daily_state, datetime.now(UTC))

    if (
        not quotes
        and settings.enable_live_sync
        and asset.asset_type in {"STOCK", "ETF", "INDEX"}
        and cooldown_remaining == 0
    ):

        def _lazy_fetch() -> None:
            with SessionLocal() as bg_db:
                synced_quotes = sync_asset_daily_quotes(
                    bg_db, akshare_provider, asset_id, force=False
                )
                if synced_quotes > 0:
                    sync_asset_valuation(bg_db, akshare_provider, asset_id, force=False)

        completed = singleflight.submit_and_wait(
            (asset_id, "DAILY_QUOTE"),
            _lazy_fetch,
            timeout_sec=4.5,
        )
        if completed:
            quotes = list(
                db.scalars(
                    select(DailyQuote)
                    .where(DailyQuote.asset_id == asset_id)
                    .order_by(DailyQuote.trade_date.asc())
                ).all()
            )
    elif quotes and settings.enable_live_sync and asset.asset_type in {"STOCK", "ETF", "INDEX"}:
        latest_market_date = probe_market_latest_trade_date(akshare_provider)
        if (
            evaluate_daily_sync_need(
                asset_id,
                latest_quote_date=quotes[-1].trade_date,
                latest_market_date=latest_market_date,
                state=daily_state,
                now=datetime.now(UTC),
            )
            == "SHOULD_SYNC"
        ):
            schedule_asset_daily_sync(asset_id)

    watchlist_ids = list(
        db.scalars(
            select(WatchlistItem.watchlist_id)
            .where(
                WatchlistItem.user_id == user_id,
                WatchlistItem.asset_id == asset_id,
            )
            .order_by(WatchlistItem.watchlist_id.asc())
        ).all()
    )
    user_meta_orm = db.get(UserAssetMeta, (user_id, asset_id))
    user_meta_dto = user_meta_orm_to_dto(user_meta_orm)

    prev_quote = quotes[-2] if len(quotes) >= 2 else None
    latest_quote_dto = daily_quote_orm_to_dto(quotes[-1], prev_quote=prev_quote) if quotes else None

    cached_spot = intraday_cache.get(f"SPOT:{asset_id}")
    spot_data = dict(cached_spot[0]) if cached_spot else None
    cached_intraday = intraday_cache.get(f"{asset_id}:{asset.asset_type}")

    if quotes and settings.enable_live_sync and asset.asset_type in {"STOCK", "ETF", "INDEX"}:
        typed_atype = cast(AssetTypeLiteral, asset.asset_type)
        if spot_data is None:
            spots = warmup_batch_spot_cache([(asset_id, typed_atype)], wait_timeout_sec=2.0)
            spot_data = spots.get(asset_id)
        if cached_intraday is None:
            pre_close_val = (
                (latest_quote_dto.prev_close or latest_quote_dto.close)
                if latest_quote_dto is not None
                else None
            )
            warmup_intraday_cache(
                asset_id,
                asset_type=typed_atype,
                pre_close=pre_close_val,
                wait_timeout_sec=None if spot_data is not None else 2.5,
            )
            cached_intraday = intraday_cache.get(f"{asset_id}:{asset.asset_type}")

    records = [daily_quote_orm_to_record(q) for q in quotes]
    latest_db_quote = quotes[-1] if quotes else None
    virtual_today = synthesize_virtual_today_from_spot(
        spot_data, latest_db_quote
    ) or synthesize_virtual_today_record(cached_intraday, latest_db_quote)
    if virtual_today is not None:
        virtual_rec, bar_utc = virtual_today
        records.append(virtual_rec)
        latest_quote_dto = daily_quote_record_to_dto(virtual_rec)
    else:
        bar_utc = None

    ctx = MetricContext(
        asset_id=asset_id,
        asset_type=asset.asset_type,
        quotes_asc=records,
        target_buy_price=user_meta_dto.target_buy_price,
        target_sell_price=user_meta_dto.target_sell_price,
    )

    window_suffix = valuation_window.lower()
    metric_ids = [
        str(item["id"]) for item in metric_registry.list_catalog(asset_type=asset.asset_type)
    ]
    for candidate in (f"pe_ttm_pct_{window_suffix}", f"pb_pct_{window_suffix}"):
        if metric_registry.get(candidate) is not None and candidate not in metric_ids:
            metric_ids.append(candidate)

    computed_raw = metric_registry.compute_metrics(ctx, metric_ids)
    metrics_out = {
        mid: MetricValueDTO(value=res.value, zone=res.zone) for mid, res in computed_raw.items()
    }
    triggered_alerts = evaluate_alerts_for_context(ctx, user_meta_dto.alert_rules)

    if virtual_today is not None:
        freshness = FreshnessMeta(
            source_mode="INTRADAY_CACHE",
            as_of=virtual_today[0].trade_date,
            as_of_time=bar_utc,
            is_stale=False,
            sync_status="READY",
        )
    elif quotes:
        freshness = FreshnessMeta(
            source_mode="EOD",
            as_of=quotes[-1].trade_date,
            is_stale=False,
            sync_status="READY",
        )
    else:
        latest_state = db.scalar(
            select(SyncState)
            .where(SyncState.target_key == asset_id, SyncState.data_type == "DAILY_QUOTE")
            .execution_options(populate_existing=True)
        )
        deferred_sec = get_l2_cooldown_remaining_sec(latest_state, datetime.now(UTC))
        if deferred_sec > 0:
            freshness = FreshnessMeta(
                source_mode="STALE_FALLBACK",
                as_of=None,
                is_stale=True,
                sync_status="DEFERRED",
                retry_after_sec=deferred_sec,
            )
        else:
            freshness = FreshnessMeta(
                source_mode="EOD",
                as_of=None,
                is_stale=False,
                sync_status="SYNCING",
                retry_after_sec=5,
            )

    etf_profile_dto: EtfProfileDTO | None = None
    if asset.asset_type == "ETF" and settings.enable_live_sync:
        try:
            profile_map = fetch_etf_profile_map(akshare_provider)
            raw_prof = profile_map.get(asset.symbol)
            if raw_prof is not None:
                etf_profile_dto = EtfProfileDTO(
                    unit_nav=raw_prof.get("unit_nav"),
                    acc_nav=raw_prof.get("acc_nav"),
                    nav_date=raw_prof.get("nav_date"),
                    nav_change_pct=raw_prof.get("nav_change_pct"),
                    subscribe_status=raw_prof.get("subscribe_status"),
                    redeem_status=raw_prof.get("redeem_status"),
                    fund_type=raw_prof.get("fund_type"),
                )
        except Exception:  # noqa: BLE001
            etf_profile_dto = None

    return AssetDetailResponse(
        asset=asset_orm_to_summary(asset),
        latest_quote=latest_quote_dto,
        realtime_snapshot=_build_realtime_snapshot(spot_data, asset.asset_type, latest_db_quote),
        etf_profile=etf_profile_dto,
        watchlist_ids=watchlist_ids,
        meta=AssetDetailMeta(
            industry_code=asset.industry_code,
            industry_name=asset.industry_name,
            list_date=asset.list_date,
            report_template=asset.report_template,
            user_meta=user_meta_dto,
        ),
        metrics=metrics_out,
        triggered_alerts=triggered_alerts,
        freshness=freshness,
    )
