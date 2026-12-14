"""自选分组管理、观测元信息编辑与动态选股查询 REST 契约模型。"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr, FreshnessMeta
from app.modules.market.helpers import (
    AssetSummaryDTO,
    DailyQuoteDTO,
    MetricValueDTO,
    TagItemDTO,
    TriggeredAlertItemDTO,
    UserAssetMetaDTO,
)


class WatchlistGroupDTO(BaseModel):
    """自选分组基础信息与成员数量。"""

    id: int
    name: str
    description: str | None = None
    is_default: bool = False
    sort_order: int = 0
    item_count: int = 0
    created_at: datetime
    updated_at: datetime


class WatchlistListResponse(BaseModel):
    """自选分组列表响应。"""

    items: list[WatchlistGroupDTO] = Field(default_factory=list)


class WatchlistCreateRequest(BaseModel):
    """新建自选分组请求载荷。"""

    name: str = Field(..., min_length=1, max_length=64)
    description: str | None = Field(default=None, max_length=255)


class WatchlistUpdateRequest(BaseModel):
    """局部更新自选分组请求载荷。"""

    name: str | None = Field(default=None, min_length=1, max_length=64)
    description: str | None = Field(default=None, max_length=255)
    is_default: bool | None = None


class WatchlistReorderRequest(BaseModel):
    """批量重排自选分组顺序请求。"""

    ordered_ids: list[int] = Field(default_factory=list)


class WatchlistItemsAddRequest(BaseModel):
    """向指定分组批量添加标的请求。"""

    asset_ids: list[str] = Field(..., min_length=1)


class WatchlistItemsAddResponse(BaseModel):
    """幂等添加自选标的响应。"""

    added_count: int
    skipped_count: int


class WatchlistItemsReorderRequest(BaseModel):
    """组内标的拖拽重排请求。"""

    ordered_asset_ids: list[str] = Field(default_factory=list)


class PriceLevelInputDTO(BaseModel):
    """自定义水平支撑/压力参考线写入模型（强制正价位校验）。"""

    id: str | None = Field(default=None, max_length=64)
    price: Decimal = Field(..., gt=0)
    label: str = Field(default="", max_length=32)
    kind: Literal["SUPPORT", "RESISTANCE", "CUSTOM"] = "CUSTOM"
    color: str = Field(default="#3b82f6", min_length=1, max_length=32)


class UserAssetMetaUpdateRequest(BaseModel):
    """局部更新单只标的标签、备忘、目标价、预警规则及水平参考线（显式传 null 即清空）。"""

    tags: list[TagItemDTO] | None = None
    note: str | None = None
    target_buy_price: Decimal | None = Field(default=None, gt=0)
    target_sell_price: Decimal | None = Field(default=None, gt=0)
    alert_rules: list[dict[str, Any]] | None = None
    price_levels: list[PriceLevelInputDTO] | None = Field(default=None, max_length=20)


class WatchlistFilterRule(BaseModel):
    """动态选股或指标筛选条件。"""

    metric: str = Field(..., min_length=1, max_length=64)
    op: str = Field(..., min_length=1, max_length=16)
    value: Decimal | str


class WatchlistQueryRequest(BaseModel):
    """统一自选浏览、指标聚合、筛选与排序请求载荷。"""

    watchlist_id: int | None = None
    asset_types: list[str] | None = None
    tags: list[str] | None = None
    only_triggered_alerts: bool = False
    metrics: list[str] = Field(default_factory=list)
    filters: list[WatchlistFilterRule] = Field(default_factory=list)
    sort_by: str = "sort_order"
    sort_order: Literal["asc", "desc"] = "asc"
    include_intraday: bool = True


class WatchlistQueryRow(BaseModel):
    """自选聚合列表单行数据。"""

    asset: AssetSummaryDTO
    quote: DailyQuoteDTO | None = None
    meta: UserAssetMetaDTO = Field(default_factory=UserAssetMetaDTO)
    sparkline: list[DecimalStr] | None = None
    metrics: dict[str, MetricValueDTO] = Field(default_factory=dict)
    triggered_alerts: list[TriggeredAlertItemDTO] = Field(default_factory=list)


class WatchlistQueryResponse(BaseModel):
    """统一自选列表 + 选股查询响应结构。"""

    items: list[WatchlistQueryRow] = Field(default_factory=list)
    total: int
    freshness: FreshnessMeta
