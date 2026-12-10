"""大盘概览、复权 K 线重采样与分时缓冲查询业务逻辑层。"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError, ValidationAppError
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset
from app.modules.market.helpers import (
    asset_orm_to_summary,
    daily_quote_orm_to_dto,
    daily_quote_orm_to_record,
)
from app.modules.market.kline_engine import (
    AdjustMode,
    KlinePeriod,
    adjust_daily_quotes,
    resample_kline_bars,
)
from app.modules.market.models import DailyQuote
from app.modules.market.schemas import (
    AssetIntradayResponse,
    AssetKlineResponse,
    IntradayBarItem,
    KlineBarItem,
    MarketBreadthDTO,
    MarketOverviewIndexItem,
    MarketOverviewResponse,
)
from app.plugins.providers import intraday_cache

DEFAULT_OVERVIEW_ASSET_IDS: tuple[str, ...] = (
    "000001.SSE",
    "399001.SZSE",
    "399006.SZSE",
    "000300.SSE",
    "000905.SSE",
)
DEFAULT_OVERVIEW_SYMBOLS: tuple[str, ...] = ("000001", "399001", "399006", "000300", "000905")
ZERO = Decimal("0")


def get_market_overview(
    db: Session,
    *,
    asset_ids: list[str] | None = None,
) -> MarketOverviewResponse:
    """聚合全市场最近交易日成交额、涨平跌家数及核心指数分时快照。"""
    latest_date: date | None = db.scalar(select(func.max(DailyQuote.trade_date)))

    total_amount = ZERO
    up_count = 0
    flat_count = 0
    down_count = 0

    if latest_date is not None:
        breadth_rows = db.execute(
            select(
                DailyQuote.close,
                DailyQuote.prev_close,
                DailyQuote.change_pct,
                DailyQuote.amount,
                Asset.asset_type,
            )
            .join(Asset, Asset.asset_id == DailyQuote.asset_id)
            .where(DailyQuote.trade_date == latest_date)
        ).all()

        non_index_rows = [r for r in breadth_rows if r.asset_type != "INDEX"]
        stat_rows = non_index_rows if non_index_rows else breadth_rows

        for close_px, prev_close_px, change_pct, amount, _ in stat_rows:
            if amount is not None:
                total_amount += amount
            pct = change_pct
            if pct is None and prev_close_px is not None and prev_close_px > ZERO:
                pct = close_px - prev_close_px
            if pct is None or pct == ZERO:
                flat_count += 1
            elif pct > ZERO:
                up_count += 1
            else:
                down_count += 1

    target_ids = list(asset_ids[:5]) if asset_ids else list(DEFAULT_OVERVIEW_ASSET_IDS)
    matched_assets = list(db.scalars(select(Asset).where(Asset.asset_id.in_(target_ids))).all())
    if not asset_ids and not matched_assets:
        matched_assets = list(
            db.scalars(
                select(Asset)
                .where(Asset.asset_type == "INDEX", Asset.symbol.in_(DEFAULT_OVERVIEW_SYMBOLS))
                .limit(5)
            ).all()
        )

    asset_map = {a.asset_id: a for a in matched_assets}
    ordered_assets = [asset_map[aid] for aid in target_ids if aid in asset_map]
    if not ordered_assets:
        ordered_assets = matched_assets[:5]

    indices_out: list[MarketOverviewIndexItem] = []
    has_sparkline = False
    for asset in ordered_assets:
        latest_quote = db.scalar(
            select(DailyQuote)
            .where(DailyQuote.asset_id == asset.asset_id)
            .order_by(DailyQuote.trade_date.desc())
            .limit(1)
        )
        cached_bars = intraday_cache.get(f"{asset.asset_id}:INDEX") or []
        sparkline = [Decimal(str(b["price"])) for b in cached_bars if b.get("price") is not None]
        if sparkline:
            has_sparkline = True
        indices_out.append(
            MarketOverviewIndexItem(
                asset=asset_orm_to_summary(asset),
                quote=daily_quote_orm_to_dto(latest_quote) if latest_quote else None,
                sparkline=sparkline,
            )
        )

    freshness = (
        FreshnessMeta(
            source_mode="INTRADAY_CACHE" if has_sparkline else "EOD",
            as_of=latest_date,
            is_stale=False,
            sync_status="READY",
        )
        if latest_date is not None or has_sparkline
        else FreshnessMeta(
            source_mode="EOD",
            as_of=None,
            is_stale=False,
            sync_status="SYNCING",
            retry_after_sec=5,
        )
    )

    return MarketOverviewResponse(
        total_amount=total_amount,
        breadth=MarketBreadthDTO(
            up_count=up_count,
            flat_count=flat_count,
            down_count=down_count,
        ),
        indices=indices_out,
        freshness=freshness,
    )


def get_asset_kline(
    db: Session,
    *,
    asset_id: str,
    period: KlinePeriod = "1D",
    adjust: AdjustMode = "qfq",
    start_date: date | None = None,
    end_date: date | None = None,
    include_valuation: bool = False,
    include_intraday: bool = True,
) -> AssetKlineResponse:
    """获取单标的复权及重采样 K 线（严格以全局最新日线因子作为 qfq 锚点）。"""
    _ = include_intraday
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    all_quotes = list(
        db.scalars(
            select(DailyQuote)
            .where(DailyQuote.asset_id == asset_id)
            .order_by(DailyQuote.trade_date.asc())
        ).all()
    )
    if not all_quotes:
        return AssetKlineResponse(
            asset_id=asset_id,
            period=period,
            adjust=adjust,
            bars=[],
            freshness=FreshnessMeta(
                source_mode="EOD",
                as_of=None,
                is_stale=False,
                sync_status="SYNCING",
                retry_after_sec=5,
            ),
        )

    anchor_factor = all_quotes[-1].adj_factor
    filtered_quotes = [
        q
        for q in all_quotes
        if (start_date is None or q.trade_date >= start_date)
        and (end_date is None or q.trade_date <= end_date)
    ]
    records = [daily_quote_orm_to_record(q) for q in filtered_quotes]
    adjusted = adjust_daily_quotes(records, adjust, anchor_adj_factor=anchor_factor)
    effective_valuation = include_valuation and period == "1D"
    bars_dto = resample_kline_bars(adjusted, period, include_valuation=effective_valuation)

    bars_out = [
        KlineBarItem(
            trade_date=b.trade_date,
            open=b.open,
            high=b.high,
            low=b.low,
            close=b.close,
            prev_close=b.pre_close,
            change_pct=b.pct_change,
            volume=b.volume,
            amount=b.amount,
            turnover_rate=b.turnover_rate,
            pe_ttm=b.pe_ttm if effective_valuation else None,
            pb=b.pb if effective_valuation else None,
            ps_ttm=b.ps_ttm if effective_valuation else None,
            total_market_cap=b.total_mv if effective_valuation else None,
        )
        for b in bars_dto
    ]

    return AssetKlineResponse(
        asset_id=asset_id,
        period=period,
        adjust=adjust,
        bars=bars_out,
        freshness=FreshnessMeta(
            source_mode="EOD",
            as_of=all_quotes[-1].trade_date,
            is_stale=False,
            sync_status="READY",
        ),
    )


def _aggregate_intraday_buckets(
    raw_bars: list[dict[str, Any]],
    period: int,
    *,
    is_index: bool,
) -> list[IntradayBarItem]:
    if period == 1:
        items: list[IntradayBarItem] = []
        for bar in raw_bars:
            px = Decimal(str(bar["price"]))
            avg_raw = bar.get("avg_price")
            items.append(
                IntradayBarItem(
                    bar_time=str(bar["timestamp"]),
                    open=px,
                    high=px,
                    low=px,
                    close=px,
                    volume=Decimal(str(bar["volume"])) if bar.get("volume") is not None else None,
                    amount=Decimal(str(bar["amount"])) if bar.get("amount") is not None else None,
                    avg_price=(None if is_index or avg_raw is None else Decimal(str(avg_raw))),
                )
            )
        return items

    buckets: list[IntradayBarItem] = []
    for i in range(0, len(raw_bars), period):
        chunk = raw_bars[i : i + period]
        prices = [Decimal(str(b["price"])) for b in chunk]
        vols = [Decimal(str(b["volume"])) for b in chunk if b.get("volume") is not None]
        amts = [Decimal(str(b["amount"])) for b in chunk if b.get("amount") is not None]
        buckets.append(
            IntradayBarItem(
                bar_time=str(chunk[-1]["timestamp"]),
                open=prices[0],
                high=max(prices),
                low=min(prices),
                close=prices[-1],
                volume=sum(vols, ZERO) if vols else None,
                amount=sum(amts, ZERO) if amts else None,
                avg_price=None,
            )
        )
    return buckets


def get_asset_intraday(
    db: Session,
    *,
    asset_id: str,
    range_mode: Literal["1D", "5D"] = "1D",
    period: int = 1,
) -> AssetIntradayResponse:
    """获取单标的分时缓存序列及 VWAP 均价线。"""
    if period not in {1, 5, 15, 30, 60}:
        raise ValidationAppError(
            "INVALID_FILTER_OP",
            f"不支持的分时分钟周期：{period}",
            detail={"period": period, "allowed": [1, 5, 15, 30, 60]},
        )
    if range_mode == "5D" and period != 1:
        raise ValidationAppError(
            "INVALID_FILTER_OP",
            "5 日分时仅支持 1 分钟周期",
            detail={"range": range_mode, "period": period},
        )

    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    latest_quote = db.scalar(
        select(DailyQuote)
        .where(DailyQuote.asset_id == asset_id)
        .order_by(DailyQuote.trade_date.desc())
        .limit(1)
    )
    prev_close = latest_quote.close if latest_quote else None
    cached_bars = intraday_cache.get(f"{asset_id}:{asset.asset_type}") or []

    bars_out = _aggregate_intraday_buckets(
        cached_bars,
        period,
        is_index=(asset.asset_type == "INDEX"),
    )
    return AssetIntradayResponse(
        asset_id=asset_id,
        range=range_mode,
        period=period,
        prev_close=prev_close,
        bars=bars_out,
        freshness=FreshnessMeta(
            source_mode="INTRADAY_CACHE",
            as_of=latest_quote.trade_date if latest_quote else None,
            is_stale=False,
            sync_status="READY",
        ),
    )
