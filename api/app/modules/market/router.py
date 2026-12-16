"""大盘概览、复权 K 线与分时走势 API 路由。"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.core.database import DbSession
from app.modules.market.boards import get_board_intraday, get_board_kline
from app.modules.market.heatmap import (
    IndustryConstituentsHeatmapResponse,
    IndustryHeatmapResponse,
    get_industry_constituents_heatmap,
    get_industry_heatmap,
)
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
def api_get_market_overview(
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
def api_get_asset_kline(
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
def api_get_asset_intraday(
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


@router.get(
    "/heatmap/industries",
    response_model=IndustryHeatmapResponse,
    summary="获取全市场一级行业板块热力图汇总",
)
def api_get_industry_heatmap() -> IndustryHeatmapResponse:
    """返回全市场行业板块涨跌幅、成交额、涨跌家数与领涨股（分级内存缓存）。"""
    return get_industry_heatmap()


@router.get(
    "/heatmap/industries/{board_name}",
    response_model=IndustryConstituentsHeatmapResponse,
    summary="获取指定行业板块成分股下钻热力图",
)
def api_get_industry_constituents_heatmap(board_name: str) -> IndustryConstituentsHeatmapResponse:
    """按行业名称下钻返回板块内成分股实时涨跌、成交额与市值。"""
    return get_industry_constituents_heatmap(board_name)


@router.get(
    "/boards/{board_name}/kline",
    response_model=AssetKlineResponse,
    summary="获取行业板块日/周/月 K 线序列（供跨品种板块对比叠加）",
)
def api_get_board_kline(
    board_name: str,
    period: Literal["1D", "1W", "1M"] = Query(default="1D", description="板块 K 线周期"),
) -> AssetKlineResponse:
    """返回指定行业板块的历史日/周/月 K 线与涨跌幅序列。"""
    return get_board_kline(board_name, period=period)


@router.get(
    "/boards/{board_name}/intraday",
    response_model=AssetIntradayResponse,
    summary="获取行业板块 1D/5D 分钟分时序列（供分时跨品种对比叠加）",
)
def api_get_board_intraday(
    board_name: str,
    range_mode: Literal["1D", "5D"] = Query(
        default="1D", alias="range", description="板块分时区间（1D / 5D）"
    ),
) -> AssetIntradayResponse:
    """返回指定行业板块的分钟分时走势与昨日收盘基线。"""
    return get_board_intraday(board_name, range_mode=range_mode)
