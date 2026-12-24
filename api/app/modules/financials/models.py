"""财报事实快照与衍生财务指标 ORM 模型定义（market Schema）。"""

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class FinancialStatement(Base):
    """财报原始快照底表：1 标的 + 1 报告期 = 1 行（market.financial_statements）。"""

    __tablename__ = "financial_statements"
    __table_args__ = (
        CheckConstraint(
            "report_type IN ('Q1', 'H1', 'Q3', 'FY')",
            name="ck_financial_statements_report_type",
        ),
        CheckConstraint(
            "report_template IN ('GENERAL', 'BANK', 'SECURITIES', 'INSURANCE')",
            name="ck_financial_statements_report_template",
        ),
        CheckConstraint(
            "currency IN ('CNY', 'HKD', 'USD')",
            name="ck_financial_statements_currency",
        ),
        CheckConstraint(
            "capex IS NULL OR capex >= 0",
            name="ck_financial_statements_capex_non_neg",
        ),
        Index(
            "ix_financial_statements_asset_date",
            "asset_id",
            text("report_date DESC"),
        ),
        Index("ix_financial_statements_announce", "announce_date"),
        {"schema": "market"},
    )

    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="CASCADE"),
        primary_key=True,
    )
    report_date: Mapped[date] = mapped_column(Date, primary_key=True)
    announce_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    report_type: Mapped[str] = mapped_column(String(16), nullable=False)
    report_template: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="GENERAL",
        server_default=text("'GENERAL'"),
    )
    currency: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
        default="CNY",
        server_default=text("'CNY'"),
    )
    is_audited: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    is_restated: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )

    total_assets: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    total_liabilities: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    parent_equity: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    revenue: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    parent_net_profit: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    deducted_net_profit: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    operating_cash_flow: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    capex: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)

    balance_sheet_items: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    income_statement_items: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    cash_flow_items: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    source_meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class FinancialMetric(Base):
    """衍生财务指标与 30 秒财务体检缓存表（market.financial_metrics）。"""

    __tablename__ = "financial_metrics"
    __table_args__ = (
        CheckConstraint(
            "period_scope IN ('FY', 'SINGLE_Q', 'TTM', 'CUMULATIVE')",
            name="ck_financial_metrics_period_scope",
        ),
        CheckConstraint(
            "report_template IN ('GENERAL', 'BANK', 'SECURITIES', 'INSURANCE')",
            name="ck_financial_metrics_report_template",
        ),
        CheckConstraint(
            "health_score IS NULL OR (health_score >= 0 AND health_score <= 100)",
            name="ck_financial_metrics_health_score_range",
        ),
        CheckConstraint(
            "health_grade IS NULL OR health_grade IN ('STRONG', 'NEUTRAL', 'CAUTION', 'RISK')",
            name="ck_financial_metrics_health_grade",
        ),
        Index(
            "ix_financial_metrics_asset_scope_date",
            "asset_id",
            "period_scope",
            text("report_date DESC"),
        ),
        Index(
            "ix_financial_metrics_scope_date",
            "period_scope",
            text("report_date DESC"),
        ),
        {"schema": "market"},
    )

    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="CASCADE"),
        primary_key=True,
    )
    period_scope: Mapped[str] = mapped_column(String(16), primary_key=True)
    report_date: Mapped[date] = mapped_column(Date, primary_key=True)
    announce_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    report_template: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="GENERAL",
        server_default=text("'GENERAL'"),
    )
    formula_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )

    revenue: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    parent_net_profit: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    deducted_net_profit: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    operating_cash_flow: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    free_cash_flow: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    revenue_yoy: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    parent_net_profit_yoy: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    gross_margin: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    net_margin: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    roe: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    roic: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    asset_turnover: Mapped[Decimal | None] = mapped_column(Numeric(12, 6), nullable=True)
    equity_multiplier: Mapped[Decimal | None] = mapped_column(Numeric(12, 6), nullable=True)
    debt_to_asset: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    ocf_to_net_profit: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    goodwill_to_equity: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    current_ratio: Mapped[Decimal | None] = mapped_column(Numeric(12, 6), nullable=True)

    health_score: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    health_grade: Mapped[str | None] = mapped_column(String(16), nullable=True)
    risk_flags: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    extra_metrics: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class RevenueBreakdown(Base):
    """个股主营业务构成表：按产品 / 行业 / 地区拆分（market.revenue_breakdowns）。"""

    __tablename__ = "revenue_breakdowns"
    __table_args__ = (
        UniqueConstraint(
            "asset_id",
            "report_date",
            "category_type",
            "item_name",
            name="uq_revenue_breakdowns_key",
        ),
        CheckConstraint(
            "category_type IN ('PRODUCT', 'INDUSTRY', 'REGION')",
            name="ck_revenue_breakdowns_category_type",
        ),
        CheckConstraint(
            "currency IN ('CNY', 'HKD', 'USD')",
            name="ck_revenue_breakdowns_currency",
        ),
        Index(
            "ix_revenue_breakdowns_lookup",
            "asset_id",
            text("report_date DESC"),
            "category_type",
        ),
        {"schema": "market"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="CASCADE"),
        nullable=False,
    )
    report_date: Mapped[date] = mapped_column(Date, nullable=False)
    category_type: Mapped[str] = mapped_column(String(16), nullable=False)
    item_name: Mapped[str] = mapped_column(String(128), nullable=False)
    revenue: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    cost: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    revenue_ratio: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    gross_margin: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    currency: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
        default="CNY",
        server_default=text("'CNY'"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Dividend(Base):
    """个股分红送配与 ETF 分红表（market.dividends）。"""

    __tablename__ = "dividends"
    __table_args__ = (
        UniqueConstraint(
            "asset_id",
            "ex_dividend_date",
            "report_date",
            "event_type",
            name="uq_dividends_event",
            postgresql_nulls_not_distinct=True,
        ),
        CheckConstraint(
            "event_type IN ('CASH', 'BONUS', 'MIXED', 'ETF_CASH')",
            name="ck_dividends_event_type",
        ),
        CheckConstraint(
            "currency IN ('CNY', 'HKD', 'USD')",
            name="ck_dividends_currency",
        ),
        Index(
            "ix_dividends_asset_ex_date",
            "asset_id",
            text("ex_dividend_date DESC"),
        ),
        {"schema": "market"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="CASCADE"),
        nullable=False,
    )
    report_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    announce_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    record_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    ex_dividend_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    pay_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    event_type: Mapped[str] = mapped_column(String(16), nullable=False)
    cash_dividend_per_share: Mapped[Decimal | None] = mapped_column(Numeric(16, 6), nullable=True)
    bonus_share_per_10: Mapped[Decimal | None] = mapped_column(Numeric(12, 4), nullable=True)
    transfer_share_per_10: Mapped[Decimal | None] = mapped_column(Numeric(12, 4), nullable=True)
    plan_desc: Mapped[str | None] = mapped_column(String(255), nullable=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    currency: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
        default="CNY",
        server_default=text("'CNY'"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
