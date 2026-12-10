"""可插拔金融指标目录查询路由。"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Query

from app.modules.metrics.schemas import MetricCatalogItem, MetricCatalogResponse
from app.plugins.metrics import metric_registry

router = APIRouter(prefix="/metrics", tags=["metrics"])


@router.get(
    "/catalog",
    response_model=MetricCatalogResponse,
    summary="获取当前 MetricRegistry 注册的全部可用指标元数据目录",
)
async def api_get_metrics_catalog(
    asset_type: Literal["STOCK", "ETF", "INDEX"] | None = Query(
        default=None,
        description="可选按资产类型过滤适用指标",
    ),
) -> MetricCatalogResponse:
    """动态暴露内置及外部扩展指标插件元数据供前端渲染。"""
    raw_items: list[dict[str, Any]] = metric_registry.list_catalog(asset_type=asset_type)
    items = [MetricCatalogItem.model_validate(item) for item in raw_items]
    return MetricCatalogResponse(items=items)
