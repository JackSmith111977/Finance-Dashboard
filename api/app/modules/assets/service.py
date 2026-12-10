"""标的搜索与详情聚合业务逻辑层。"""

from __future__ import annotations

from typing import Literal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset
from app.modules.assets.schemas import (
    AssetDetailMeta,
    AssetDetailResponse,
    AssetSearchItem,
    AssetSearchResponse,
)
from app.modules.market.helpers import (
    DEFAULT_USER_ID,
    MetricValueDTO,
    asset_orm_to_summary,
    daily_quote_orm_to_dto,
    daily_quote_orm_to_record,
    evaluate_alerts_for_context,
    user_meta_orm_to_dto,
)
from app.modules.market.models import DailyQuote
from app.modules.watchlist.models import UserAssetMeta, Watchlist, WatchlistItem
from app.plugins.metrics import MetricContext, metric_registry


def search_assets(
    db: Session,
    *,
    q: str,
    asset_types: list[str] | None = None,
    include_inactive: bool = False,
    limit: int = 20,
    user_id: str = DEFAULT_USER_ID,
) -> AssetSearchResponse:
    """仅检索本地 market.assets，匹配代码、名称与拼音并附带自选标记。"""
    pattern = f"%{q.strip()}%"
    conditions = [
        or_(
            Asset.symbol.ilike(pattern),
            Asset.name.ilike(pattern),
            Asset.pinyin.ilike(pattern),
        )
    ]
    if asset_types:
        conditions.append(Asset.asset_type.in_(asset_types))
    if not include_inactive:
        conditions.append(Asset.is_active.is_(True))

    total = db.scalar(select(func.count()).select_from(Asset).where(*conditions)) or 0
    rows = list(
        db.scalars(select(Asset).where(*conditions).order_by(Asset.symbol.asc()).limit(limit)).all()
    )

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
    return AssetSearchResponse(items=items, total=total)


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

    records = [daily_quote_orm_to_record(q) for q in quotes]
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

    latest_quote_dto = daily_quote_orm_to_dto(quotes[-1]) if quotes else None
    freshness = (
        FreshnessMeta(
            source_mode="EOD",
            as_of=quotes[-1].trade_date,
            is_stale=False,
            sync_status="READY",
        )
        if quotes
        else FreshnessMeta(
            source_mode="EOD",
            as_of=None,
            is_stale=False,
            sync_status="SYNCING",
            retry_after_sec=5,
        )
    )

    return AssetDetailResponse(
        asset=asset_orm_to_summary(asset),
        latest_quote=latest_quote_dto,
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
