"""标的搜索与详情聚合 REST 接口 Pydantic 契约模型。"""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr, FreshnessMeta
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


class OrderBookLevelDTO(BaseModel):
    """五档买卖盘口单档价量（手）。"""

    price: DecimalStr
    volume: int


class RealtimeSnapshotDTO(BaseModel):
    """分钟级实时盘口快照与盘面衍生字段（源自 qt.gtimg.cn）。"""

    as_of_time: str | None = None
    bids: list[OrderBookLevelDTO] = Field(default_factory=list)
    asks: list[OrderBookLevelDTO] = Field(default_factory=list)
    bid_ask_ratio: DecimalStr | None = None
    bid_ask_diff: int | None = None
    outer_vol: int | None = None
    inner_vol: int | None = None
    volume_ratio: DecimalStr | None = None
    amplitude: DecimalStr | None = None
    limit_up: DecimalStr | None = None
    limit_down: DecimalStr | None = None
    circulating_market_cap: DecimalStr | None = None
    iopv: DecimalStr | None = None
    premium_rate: DecimalStr | None = None
    fund_shares: DecimalStr | None = None
    fund_scale: DecimalStr | None = None


class EtfProfileDTO(BaseModel):
    """场内 ETF 官方单位净值与申赎档案（源自同花顺低频快照）。"""

    unit_nav: DecimalStr | None = None
    acc_nav: DecimalStr | None = None
    nav_date: date | None = None
    nav_change_pct: DecimalStr | None = None
    subscribe_status: str | None = None
    redeem_status: str | None = None
    fund_type: str | None = None


class AssetConstituentItemDTO(BaseModel):
    """ETF / 指数单只成分股明细（含实时行情与当日估算拉动贡献）。"""

    constituent_asset_id: str | None = None
    symbol: str
    name: str
    weight: DecimalStr | None = None
    shares: DecimalStr | None = None
    industry_name: str | None = None
    latest_price: DecimalStr | None = None
    change_pct: DecimalStr | None = None
    contribution_pct: DecimalStr | None = None


class IndustryAllocationItemDTO(BaseModel):
    """ETF / 指数行业权重暴露条目。"""

    industry_name: str
    weight: DecimalStr


class AssetConstituentsResponse(BaseModel):
    """ETF / 指数成分股穿透分析聚合响应。"""

    asset_id: str
    asset_type: str
    source_type: Literal["ETF_PCF", "ETF_QUARTERLY", "INDEX_WEIGHT"] | None = None
    source_label: str | None = None
    as_of_date: date | None = None
    total_count: int = 0
    top_10_weight: DecimalStr | None = None
    items: list[AssetConstituentItemDTO] = Field(default_factory=list)
    industry_allocation: list[IndustryAllocationItemDTO] = Field(default_factory=list)


class AssetPeersResponse(BaseModel):
    """同行业同行标的推荐清单响应。"""

    asset_id: str
    industry_name: str | None = None
    items: list[AssetSummaryDTO] = Field(default_factory=list)


class AssetDetailResponse(BaseModel):
    """标的详情页首屏全量聚合响应结构。"""

    asset: AssetSummaryDTO
    latest_quote: DailyQuoteDTO | None = None
    realtime_snapshot: RealtimeSnapshotDTO | None = None
    etf_profile: EtfProfileDTO | None = None
    watchlist_ids: list[int] = Field(default_factory=list)
    meta: AssetDetailMeta
    metrics: dict[str, MetricValueDTO] = Field(default_factory=dict)
    triggered_alerts: list[TriggeredAlertItemDTO] = Field(default_factory=list)
    freshness: FreshnessMeta
