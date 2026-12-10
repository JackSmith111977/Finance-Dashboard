"""大盘概览、复权 K 线与分时走势 API 路由。"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.core.database import DbSession
from app.modules.market.kline_engine import AdjustMode, KlinePeriod
from app.modules.market.schemas import (
    AssetIntradayResponse,
    AssetKlineResponse,
    MarketOverviewResponse,
)
from app.modules.market.service import get_asset_intraday, get_asset_kline, get_market_overview

router = APIRouter(prefix="/market", tags=["market"])


@router.get(
    "/overview",
    response_model=MarketOverviewResponse,
    summary="获取大盘总成交额、涨平跌家数及核心指数分时快照",
)
async def api_get_market_overview(
    db: DbSession,
    asset_ids: str | None = Query(
        default=None,
        description="逗号分隔指数 asset_id 列表（最多 5 个）",
    ),
) -> MarketOverviewResponse:
    """聚合并返回大盘统计及指定核心指数最新快照。"""
    parsed_ids = [s.strip() for s in asset_ids.split(",") if s.strip()] if asset_ids else None
    return get_market_overview(db, asset_ids=parsed_ids)


@router.get(
    "/assets/{asset_id}/kline",
    response_model=AssetKlineResponse,
    summary="获取单标的多周期（1D/1W/1M）等比复权 K 线",
)
async def api_get_asset_kline(
    asset_id: str,
    db: DbSession,
    period: Annotated[KlinePeriod, Query(description="K 线周期")] = "1D",
    adjust: Annotated[AdjustMode, Query(description="复权口径")] = "qfq",
    start_date: Annotated[date | None, Query(description="起始日期（YYYY-MM-DD）")] = None,
    end_date: Annotated[date | None, Query(description="结束日期（YYYY-MM-DD）")] = None,
    include_valuation: bool = Query(default=False, description="是否附带估值（仅 1D 生效）"),
    include_intraday: bool = Query(default=True, description="是否拼装盘中未完结柱"),
) -> AssetKlineResponse:
    """返回基于全局最新锚点计算的复权及周期重采样 K 线。"""
    return get_asset_kline(
        db,
        asset_id=asset_id,
        period=period,
        adjust=adjust,
        start_date=start_date,
        end_date=end_date,
        include_valuation=include_valuation,
        include_intraday=include_intraday,
    )


@router.get(
    "/assets/{asset_id}/intraday",
    response_model=AssetIntradayResponse,
    summary="获取单标的 1D/5D 分钟级分时与 VWAP 均价线",
)
async def api_get_asset_intraday(
    asset_id: str,
    db: DbSession,
    range_mode: Literal["1D", "5D"] = Query(default="1D", alias="range", description="分时区间"),
    period: int = Query(default=1, description="分钟聚合周期（1/5/15/30/60）"),
) -> AssetIntradayResponse:
    """从分时内存缓存读取或聚合法定分钟周期分时序列。"""
    return get_asset_intraday(
        db,
        asset_id=asset_id,
        range_mode=range_mode,
        period=period,
    )
