"""标的搜索与详情聚合 API 路由。"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query

from app.core.database import DbSession
from app.modules.assets.constituents import get_asset_constituents
from app.modules.assets.schemas import (
    AssetConstituentsResponse,
    AssetDetailResponse,
    AssetPeersResponse,
    AssetSearchResponse,
)
from app.modules.assets.service import get_asset_detail, list_asset_peers, search_assets

router = APIRouter(prefix="/assets", tags=["assets"])


@router.get(
    "/search",
    response_model=AssetSearchResponse,
    summary="模糊搜索本地标的清单（支持证券代码、简称、拼音）",
)
def api_search_assets(
    db: DbSession,
    q: str = Query(
        default="",
        max_length=64,
        description="搜索关键字（为空时返回自选优先的默认标的列表）",
    ),
    asset_types: str | None = Query(
        default=None,
        description="逗号分隔资产类型过滤，如 STOCK,ETF,INDEX",
    ),
    include_inactive: bool = Query(default=False, description="是否包含退市/停牌标的"),
    limit: int = Query(default=20, ge=1, le=100, description="返回数量上限（默认 20，最大 100）"),
    offset: int = Query(default=0, ge=0, description="分页偏移量（默认 0）"),
) -> AssetSearchResponse:
    """检索本地主数据表并返回模糊匹配清单及自选状态。"""
    parsed_types = (
        [t.strip().upper() for t in asset_types.split(",") if t.strip()] if asset_types else None
    )
    return search_assets(
        db,
        q=q,
        asset_types=parsed_types,
        include_inactive=include_inactive,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{asset_id}",
    response_model=AssetDetailResponse,
    summary="获取单个标的首屏详情、行情指标、观测元信息与命中预警",
)
def api_get_asset_detail(
    asset_id: str,
    db: DbSession,
    include_intraday: bool = Query(default=True, description="是否附带盘中新鲜度判断"),
    valuation_window: Literal["3Y", "5Y", "10Y", "ALL"] = Query(
        default="5Y",
        description="估值分位默认回望窗口",
    ),
) -> AssetDetailResponse:
    """聚合并返回单个标的详情视图；无本地行情时返回 SYNCING 新鲜度状态。"""
    _ = include_intraday
    return get_asset_detail(
        db,
        asset_id=asset_id,
        valuation_window=valuation_window,
    )


@router.get(
    "/{asset_id}/peers",
    response_model=AssetPeersResponse,
    summary="获取同行业本地同行标的推荐列表（按最新市值优先）",
)
def api_get_asset_peers(
    asset_id: str,
    db: DbSession,
    limit: int = Query(default=8, ge=1, le=20, description="返回同行数量上限（1..20，默认 8）"),
) -> AssetPeersResponse:
    """基于本地 market.assets.industry_name 查询同行标的清单，0 额外外部请求。"""
    return list_asset_peers(db, asset_id=asset_id, limit=limit)


@router.get(
    "/{asset_id}/constituents",
    response_model=AssetConstituentsResponse,
    summary="获取 ETF 或指数成分股权重穿透清单、行业暴露与实时拉动贡献",
)
def api_get_asset_constituents(
    asset_id: str,
    db: DbSession,
    limit: int = Query(
        default=100,
        ge=1,
        le=200,
        description="返回成分股数量上限（1..200，默认 100）",
    ),
    refresh: bool = Query(default=False, description="是否跳过当日/7日缓存强制重拉上游"),
) -> AssetConstituentsResponse:
    """聚合 ETF（PCF/季报）或指数（中证/国证）成分股权重与腾讯实时涨跌贡献。"""
    return get_asset_constituents(db, asset_id=asset_id, limit=limit, refresh=refresh)
