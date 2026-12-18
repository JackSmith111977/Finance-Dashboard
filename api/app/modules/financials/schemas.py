"""财报分析模块 REST 请求与响应 Pydantic 模型（全链路 snake_case + DecimalStr）。"""

from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr, FreshnessMeta

PeriodScopeLiteral = Literal["FY", "SINGLE_Q", "TTM", "CUMULATIVE"]
StatementTypeLiteral = Literal["BALANCE_SHEET", "INCOME_STATEMENT", "CASH_FLOW"]
StatementViewLiteral = Literal["CUMULATIVE", "SINGLE_Q"]
ReportTemplateLiteral = Literal["GENERAL", "BANK", "SECURITIES", "INSURANCE"]
HealthGradeLiteral = Literal["STRONG", "NEUTRAL", "CAUTION", "RISK"]


class HealthDimensions(BaseModel):
    """30 秒体检五维能力分项（0~100，驱动雷达图渲染）。"""

    profitability: int = Field(..., description="盈利能力维度得分（0~100）")
    growth: int = Field(..., description="成长动能维度得分（0~100）")
    cash_flow: int = Field(..., description="现金流含金量维度得分（0~100）")
    solvency: int = Field(..., description="偿债安全维度得分（0~100）")
    quality: int = Field(..., description="资产与盈利质量维度得分（0~100）")


class RiskFlag(BaseModel):
    """排雷红绿灯检核条目。"""

    code: str = Field(..., description="稳定排雷规则标识码")
    level: Literal["PASS", "WARN", "DANGER"] = Field(..., description="风险等级：PASS/WARN/DANGER")
    title: str = Field(..., description="中文检核项目标题")
    value: str = Field(..., description="当期实测指标格式化字符串")
    threshold: str = Field(..., description="安全参考阈值描述")
    detail: str = Field(..., description="中文结论解读")


class BalanceSlice(BaseModel):
    """资产负债构成双环图单个切片。"""

    key: str = Field(..., description="规范化切片键")
    label: str = Field(..., description="中文切片名称")
    value: DecimalStr = Field(..., description="基准币种金额（元）")
    ratio: DecimalStr = Field(..., description="占总资产或资本总额的小数比例")
    category: Literal["equity", "non_interest", "interest"] | None = Field(
        default=None,
        description="负债/权益端大类属性（用于有息与无息负债着色区分）",
    )
    composition: str | None = Field(
        default=None,
        description="对应资产负债表科目组成说明",
    )


class BalanceStructureData(BaseModel):
    """资产负债构成双环图与偿债安全垫对照数据。"""

    total_assets: DecimalStr = Field(..., description="资产总计（元）")
    debt_to_asset: DecimalStr = Field(..., description="资产负债率（小数比例）")
    interest_bearing_debt_ratio: DecimalStr | None = Field(
        default=None,
        description="有息负债率（有息负债 / 总资产，小数比例）",
    )
    cash_and_equivalents: DecimalStr = Field(
        ..., description="货币资金（或银行现金及存放央行，元）"
    )
    short_term_debt: DecimalStr | None = Field(default=None, description="短期有息负债（元）")
    interest_bearing_debt: DecimalStr | None = Field(default=None, description="总有息负债（元）")
    cash_to_short_debt: DecimalStr | None = Field(default=None, description="现金短债比（倍数）")
    assets_slices: list[BalanceSlice] = Field(default_factory=list, description="左环资产构成切片")
    liabilities_equity_slices: list[BalanceSlice] = Field(
        default_factory=list,
        description="右环资本与有息/无息负债构成切片",
    )


class SankeyNode(BaseModel):
    """利润流向桑基图节点。"""

    name: str = Field(..., description="节点名称")
    category: str = Field(..., description="节点分类：revenue/cost/pool/expense/tax/profit")


class SankeyLink(BaseModel):
    """利润流向桑基图流向边。"""

    source: str = Field(..., description="流向起点节点名")
    target: str = Field(..., description="流向终点节点名")
    value: DecimalStr = Field(..., description="流向金额（正值，元）")


class SankeyDiagramData(BaseModel):
    """利润流向桑基图结构化数据。"""

    nodes: list[SankeyNode] = Field(default_factory=list, description="桑基图节点列表")
    links: list[SankeyLink] = Field(default_factory=list, description="桑基图流向边列表")


class FinancialMetricPoint(BaseModel):
    """单个报告期在特定口径下的完整指标、体检、双环与桑基快照。"""

    report_date: date = Field(..., description="报告期截止日")
    announce_date: date | None = Field(default=None, description="实际披露日（防未来函数锚点）")
    report_type: Literal["Q1", "H1", "Q3", "FY"] = Field(..., description="报告期类型")
    period_scope: PeriodScopeLiteral = Field(..., description="指标观察口径")
    report_template: ReportTemplateLiteral = Field(..., description="财报行业模板")
    formula_version: int = Field(..., description="衍生指标口径版本号")
    revenue: DecimalStr | None = Field(default=None, description="营业总收入（元）")
    parent_net_profit: DecimalStr | None = Field(default=None, description="归母净利润（元）")
    deducted_net_profit: DecimalStr | None = Field(default=None, description="扣非归母净利润（元）")
    operating_cash_flow: DecimalStr | None = Field(default=None, description="经营现金流净额（元）")
    free_cash_flow: DecimalStr | None = Field(default=None, description="自由现金流（元）")
    revenue_yoy: DecimalStr | None = Field(default=None, description="营收同比增速（小数比例）")
    parent_net_profit_yoy: DecimalStr | None = Field(
        default=None,
        description="归母净利润同比增速（小数比例）",
    )
    gross_margin: DecimalStr | None = Field(default=None, description="毛利率（小数比例）")
    net_margin: DecimalStr | None = Field(default=None, description="净利率（小数比例）")
    roe: DecimalStr | None = Field(default=None, description="归母净资产收益率（小数比例）")
    roic: DecimalStr | None = Field(default=None, description="投入资本回报率（小数比例）")
    asset_turnover: DecimalStr | None = Field(default=None, description="总资产周转率（倍数）")
    equity_multiplier: DecimalStr | None = Field(default=None, description="权益乘数（倍数）")
    debt_to_asset: DecimalStr | None = Field(default=None, description="资产负债率（小数比例）")
    ocf_to_net_profit: DecimalStr | None = Field(default=None, description="净现比（小数比例）")
    goodwill_to_equity: DecimalStr | None = Field(
        default=None,
        description="商誉占净资产比例（小数比例）",
    )
    current_ratio: DecimalStr | None = Field(default=None, description="流动比率（倍数）")
    health_score: int | None = Field(default=None, description="当期 30 秒体检评分（0~100）")
    health_grade: HealthGradeLiteral | None = Field(default=None, description="当期体检结论等级")
    health_dimensions: HealthDimensions | None = Field(
        default=None,
        description="五维能力分项得分（驱动雷达图）",
    )
    risk_flags: list[RiskFlag] = Field(default_factory=list, description="当期排雷红绿灯清单")
    extra_metrics: dict[str, Any] = Field(
        default_factory=dict,
        description="扩展比率（速动比/现金短债比/周转天数/QoQ/金融模板专属指标）",
    )
    balance_structure: BalanceStructureData | None = Field(
        default=None,
        description="当期资产负债双环切片与偿债安全垫对照数据",
    )
    sankey: SankeyDiagramData | None = Field(default=None, description="当期利润流向桑基图")


class FinancialSummaryResponse(BaseModel):
    """GET /assets/{asset_id}/financials/summary 响应模型。"""

    asset_id: str = Field(..., description="标的全局唯一标识")
    report_template: ReportTemplateLiteral = Field(..., description="当前适用行业财报模板")
    period_scope: Literal["TTM", "FY", "SINGLE_Q"] = Field(..., description="统计口径")
    latest_report_date: date | None = Field(default=None, description="当前口径最新报告期")
    announce_date: date | None = Field(default=None, description="对应实际披露日")
    formula_version: int = Field(..., description="衍生指标口径版本号")
    health_score: int | None = Field(default=None, description="综合财务体检评分（0~100）")
    health_grade: HealthGradeLiteral | None = Field(default=None, description="体检等级")
    health_dimensions: HealthDimensions | None = Field(default=None, description="五维雷达得分")
    risk_flags: list[RiskFlag] = Field(default_factory=list, description="6 项排雷红绿灯")
    headline_metrics: FinancialMetricPoint | None = Field(default=None, description="最新一期指标")
    balance_structure: BalanceStructureData | None = Field(
        default=None,
        description="最新一期资产负债双环切片与安全垫",
    )
    sankey: SankeyDiagramData | None = Field(default=None, description="最新一期利润流向桑基图")
    freshness: FreshnessMeta = Field(..., description="数据新鲜度与后台同步状态")


class FinancialMetricsResponse(BaseModel):
    """GET /assets/{asset_id}/financials/metrics 响应模型。"""

    asset_id: str = Field(..., description="标的全局唯一标识")
    report_template: ReportTemplateLiteral = Field(..., description="当前适用行业财报模板")
    period_scope: PeriodScopeLiteral = Field(..., description="指标观察口径")
    items: list[FinancialMetricPoint] = Field(
        default_factory=list,
        description="按报告期升序排列的指标与结构快照序列（支撑零请求年份联动）",
    )
    freshness: FreshnessMeta = Field(..., description="数据新鲜度与同步状态")


class StatementPeriodMeta(BaseModel):
    """原始三表矩阵列头报告期元数据。"""

    report_date: date = Field(..., description="报告期截止日")
    announce_date: date | None = Field(default=None, description="实际披露日")
    report_type: Literal["Q1", "H1", "Q3", "FY"] = Field(..., description="报告期类型")
    source_provider: str | None = Field(default=None, description="该子表数据源标识")


class StatementLineRow(BaseModel):
    """原始三表二维矩阵单行标准科目。"""

    key: str = Field(..., description="Canonical 标准科目 Key")
    label: str = Field(..., description="中文规范科目名")
    group: str = Field(..., description="财务报表分组标题")
    is_highlight: bool = Field(default=False, description="是否为核心高亮汇总科目")
    depth: int = Field(default=0, description="层级缩进深度")
    values: dict[str, str | None] = Field(
        default_factory=dict,
        description="报告期 ISO 日期到金额字符串（元）的映射",
    )
    yoy_values: dict[str, str | None] = Field(
        default_factory=dict,
        description="报告期 ISO 日期到同比增减幅（小数比例）的映射",
    )


class FinancialStatementsResponse(BaseModel):
    """GET /assets/{asset_id}/financials/statements 响应模型。"""

    asset_id: str = Field(..., description="标的全局唯一标识")
    statement_type: StatementTypeLiteral = Field(..., description="报表类型")
    view: StatementViewLiteral = Field(..., description="累计或单季视图")
    periods: list[StatementPeriodMeta] = Field(default_factory=list, description="时间列头列表")
    rows: list[StatementLineRow] = Field(default_factory=list, description="标准科目行矩阵")
    has_more_history: bool = Field(
        default=False,
        description="是否尚未拉取近 8 年之前的全上市历史财报",
    )
    freshness: FreshnessMeta = Field(..., description="数据新鲜度与同步状态")


class FinancialSyncRequest(BaseModel):
    """POST /assets/{asset_id}/financials/sync 请求体。"""

    mode: Literal["incremental", "full_history", "recompute_only"] = Field(
        default="incremental",
        description="同步模式：incremental 增量 / full_history 全历史 / recompute_only 仅重算",
    )


class FinancialSyncResponse(BaseModel):
    """POST /assets/{asset_id}/financials/sync 202 响应模型。"""

    asset_id: str = Field(..., description="标的全局唯一标识")
    data_type: Literal["FINANCIAL_STATEMENT"] = Field(
        default="FINANCIAL_STATEMENT",
        description="同步数据类型标识",
    )
    accepted: bool = Field(..., description="是否已被后端接收并入队执行")
    sync_status: Literal["READY", "SYNCING", "DEFERRED"] = Field(..., description="当前同步态")
    retry_after_sec: int | None = Field(default=None, description="建议前端下次轮询秒数")
