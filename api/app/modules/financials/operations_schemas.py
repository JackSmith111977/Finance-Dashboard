"""经营与分红、同业横向对比 REST Pydantic 模型（snake_case + DecimalStr）。"""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr, FreshnessMeta

RevenueCategoryLiteral = Literal["PRODUCT", "INDUSTRY", "REGION"]
DividendEventLiteral = Literal["CASH", "BONUS", "MIXED", "ETF_CASH"]
OperationsSyncScopeLiteral = Literal["all", "revenue_breakdown", "dividends"]
PeerSyncStatusLiteral = Literal["READY", "SYNCING", "EMPTY"]


class RevenueBreakdownItem(BaseModel):
    """单期主营构成单项明细。"""

    item_name: str = Field(..., description="项目名称（产品/行业/地区）")
    revenue: DecimalStr | None = Field(default=None, description="主营收入（元）")
    revenue_ratio: DecimalStr | None = Field(default=None, description="收入占比（小数比例）")
    cost: DecimalStr | None = Field(default=None, description="主营成本（元）")
    gross_margin: DecimalStr | None = Field(default=None, description="毛利率（小数比例）")


class RevenueBreakdownPeriodSeries(BaseModel):
    """用于前端多期堆叠占比图的单期汇总切片。"""

    report_date: date = Field(..., description="报告期截止日")
    items: list[RevenueBreakdownItem] = Field(
        default_factory=list,
        description="该期主营构成（按收入降序，最多保留前 5 大项加「其他」汇总）",
    )


class RevenueBreakdownResponse(BaseModel):
    """GET /api/v1/assets/{asset_id}/operations/revenue-breakdown 响应体。"""

    asset_id: str = Field(..., description="标的唯一标识")
    category_type: RevenueCategoryLiteral = Field(..., description="分类维度")
    selected_report_date: date | None = Field(default=None, description="当前展示报告期")
    available_dates: list[date] = Field(default_factory=list, description="可选历史报告期（降序）")
    items: list[RevenueBreakdownItem] = Field(default_factory=list, description="当期完整明细")
    history_series: list[RevenueBreakdownPeriodSeries] = Field(
        default_factory=list,
        description="近 6 期构成演变序列（升序，零额外请求驱动堆叠图）",
    )
    freshness: FreshnessMeta = Field(..., description="数据新鲜度与同步状态")


class DividendAnnualSummary(BaseModel):
    """按除权年份汇总的每股/每份派现总额（驱动年度派现柱图）。"""

    year: int = Field(..., description="除权年份")
    total_cash_per_share: DecimalStr = Field(..., description="当年累计税前派现（元/股或元/份）")
    event_count: int = Field(..., description="当年分红次数")


class DividendEventItem(BaseModel):
    """单次分红送配事件明细。"""

    report_date: date | None = Field(default=None, description="归属报告期（ETF 可空）")
    announce_date: date | None = Field(default=None, description="方案公告日")
    record_date: date | None = Field(default=None, description="股权登记日")
    ex_dividend_date: date | None = Field(default=None, description="除权除息日")
    pay_date: date | None = Field(default=None, description="派息日")
    event_type: DividendEventLiteral = Field(..., description="事件类型：CASH/BONUS/MIXED/ETF_CASH")
    cash_dividend_per_share: DecimalStr | None = Field(
        default=None,
        description="税前每股/每份派现金额（元）",
    )
    bonus_share_per_10: DecimalStr | None = Field(default=None, description="每 10 股送股数")
    transfer_share_per_10: DecimalStr | None = Field(default=None, description="每 10 股转增数")
    plan_desc: str | None = Field(default=None, description="原始分红方案说明")
    provider: str = Field(..., description="数据源标识（cninfo/em_f10/sina）")


class DividendsResponse(BaseModel):
    """GET /api/v1/assets/{asset_id}/operations/dividends 响应体。"""

    asset_id: str = Field(..., description="标的唯一标识")
    asset_type: str = Field(..., description="标的类型：STOCK / ETF")
    cumulative_cash_per_share: DecimalStr = Field(
        ...,
        description="历史累计税前每股/每份派现总额（元）",
    )
    latest_ttm_dividend_yield: DecimalStr | None = Field(
        default=None,
        description="最新 TTM 股息率（小数比例）",
    )
    annual_summary: list[DividendAnnualSummary] = Field(
        default_factory=list,
        description="按除权年份升序的年度派现汇总",
    )
    events: list[DividendEventItem] = Field(
        default_factory=list,
        description="分红事件列表（按除权日/公告日降序）",
    )
    freshness: FreshnessMeta = Field(..., description="数据新鲜度与同步状态")


class OperationsSyncRequest(BaseModel):
    """POST /api/v1/assets/{asset_id}/operations/sync 请求体。"""

    scope: OperationsSyncScopeLiteral = Field(
        default="all",
        description="同步范围：all / revenue_breakdown / dividends",
    )


class OperationsSyncResponse(BaseModel):
    """POST /api/v1/assets/{asset_id}/operations/sync 202 响应体。"""

    asset_id: str = Field(..., description="标的唯一标识")
    scope: OperationsSyncScopeLiteral = Field(..., description="触发范围")
    accepted: bool = Field(..., description="是否已接受后台任务")
    sync_status: Literal["SYNCING", "READY"] = Field(..., description="任务状态")
    retry_after_sec: int | None = Field(default=None, description="建议前端轮询间隔（秒）")


class PeerMetricItem(BaseModel):
    """同业对比表格单行指标快照。"""

    asset_id: str = Field(..., description="标的唯一标识")
    name: str = Field(..., description="标的名称")
    industry_name: str | None = Field(default=None, description="所属行业名称")
    report_date: date | None = Field(default=None, description="财务指标报告期")
    roe: DecimalStr | None = Field(default=None, description="归母净资产收益率（小数比例）")
    gross_margin: DecimalStr | None = Field(default=None, description="毛利率（小数比例）")
    net_margin: DecimalStr | None = Field(default=None, description="净利率（小数比例）")
    revenue_yoy: DecimalStr | None = Field(default=None, description="营收同比增速（小数比例）")
    parent_net_profit_yoy: DecimalStr | None = Field(
        default=None,
        description="归母净利同比增速（小数比例）",
    )
    ocf_to_net_profit: DecimalStr | None = Field(default=None, description="净现比（小数比例）")
    debt_to_asset: DecimalStr | None = Field(default=None, description="资产负债率（小数比例）")
    pe_ttm: DecimalStr | None = Field(default=None, description="滚动市盈率 PE(TTM)")
    pb: DecimalStr | None = Field(default=None, description="市净率 PB")
    dividend_yield: DecimalStr | None = Field(default=None, description="最新 TTM 股息率（小数）")
    total_market_cap: DecimalStr | None = Field(default=None, description="总市值（元）")
    health_score: int | None = Field(default=None, description="后端兼容体检分（0~100）")
    sync_status: PeerSyncStatusLiteral = Field(default="READY", description="该标的财报就绪状态")


class FinancialPeersResponse(BaseModel):
    """GET /api/v1/assets/{asset_id}/financials/peers 响应体。"""

    asset_id: str = Field(..., description="目标标的 ID")
    industry_name: str | None = Field(default=None, description="目标标的所属行业")
    period_scope: Literal["TTM", "FY", "SINGLE_Q"] = Field(..., description="对比财务口径")
    is_custom_peers: bool = Field(default=False, description="是否为手动指定对标股")
    target: PeerMetricItem = Field(..., description="目标标的核心对比指标")
    peers: list[PeerMetricItem] = Field(default_factory=list, description="同业对标股列表（≤4只）")
    freshness: FreshnessMeta = Field(..., description="数据新鲜度与同步状态")
