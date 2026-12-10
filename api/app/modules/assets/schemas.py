"""标的搜索与详情聚合 REST 接口 Pydantic 契约模型。"""

from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field

from app.core.schemas import FreshnessMeta
from app.modules.market.helpers import (
    AssetSummaryDTO,
    DailyQuoteDTO,
    MetricValueDTO,
    TriggeredAlertItemDTO,
    UserAssetMetaDTO,
)


class AssetSearchItem(AssetSummaryDTO):
    """全局搜索结果单条标的（含当前用户自选纳入标记）。"""

    in_default_watchlist: bool = False
    in_any_watchlist: bool = False


class AssetSearchResponse(BaseModel):
    """标的搜索接口响应结构。"""

    items: list[AssetSearchItem] = Field(default_factory=list)
    total: int
    has_more: bool = False


class AssetDetailMeta(BaseModel):
    """标的静态基本面与用户观测元数据聚合视图。"""

    industry_code: str | None = None
    industry_name: str | None = None
    list_date: date | None = None
    report_template: str = "NONE"
    user_meta: UserAssetMetaDTO = Field(default_factory=UserAssetMetaDTO)


class AssetDetailResponse(BaseModel):
    """标的详情页首屏全量聚合响应结构。"""

    asset: AssetSummaryDTO
    latest_quote: DailyQuoteDTO | None = None
    watchlist_ids: list[int] = Field(default_factory=list)
    meta: AssetDetailMeta
    metrics: dict[str, MetricValueDTO] = Field(default_factory=dict)
    triggered_alerts: list[TriggeredAlertItemDTO] = Field(default_factory=list)
    freshness: FreshnessMeta
