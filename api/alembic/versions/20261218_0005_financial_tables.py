"""新增 market.financial_statements、market.financial_metrics 并扩展 sync_states 枚举

Revision ID: 20261218_0005
Revises: 20261216_0004
Create Date: 2026-12-18 18:05:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261218_0005"
down_revision: str | Sequence[str] | None = "20261216_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """新建财报事实与指标派生两张核心表，并扩展 sync_states.data_type 校验约束。"""
    op.create_table(
        "financial_statements",
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column("announce_date", sa.Date(), nullable=True),
        sa.Column("report_type", sa.String(length=16), nullable=False),
        sa.Column(
            "report_template",
            sa.String(length=16),
            server_default=sa.text("'GENERAL'"),
            nullable=False,
        ),
        sa.Column(
            "currency",
            sa.String(length=8),
            server_default=sa.text("'CNY'"),
            nullable=False,
        ),
        sa.Column("is_audited", sa.Boolean(), nullable=True),
        sa.Column(
            "is_restated",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column("total_assets", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("total_liabilities", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("parent_equity", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("revenue", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("parent_net_profit", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("deducted_net_profit", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("operating_cash_flow", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("capex", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column(
            "balance_sheet_items",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "income_statement_items",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "cash_flow_items",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "source_meta",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "report_type IN ('Q1', 'H1', 'Q3', 'FY')",
            name="ck_financial_statements_report_type",
        ),
        sa.CheckConstraint(
            "report_template IN ('GENERAL', 'BANK', 'SECURITIES', 'INSURANCE')",
            name="ck_financial_statements_report_template",
        ),
        sa.CheckConstraint(
            "currency IN ('CNY', 'HKD', 'USD')",
            name="ck_financial_statements_currency",
        ),
        sa.CheckConstraint(
            "capex IS NULL OR capex >= 0",
            name="ck_financial_statements_capex_non_neg",
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["market.assets.asset_id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("asset_id", "report_date"),
        schema="market",
    )
    op.create_index(
        "ix_financial_statements_asset_date",
        "financial_statements",
        ["asset_id", sa.text("report_date DESC")],
        unique=False,
        schema="market",
    )
    op.create_index(
        "ix_financial_statements_announce",
        "financial_statements",
        ["announce_date"],
        unique=False,
        schema="market",
    )

    op.create_table(
        "financial_metrics",
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("period_scope", sa.String(length=16), nullable=False),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column("announce_date", sa.Date(), nullable=True),
        sa.Column(
            "report_template",
            sa.String(length=16),
            server_default=sa.text("'GENERAL'"),
            nullable=False,
        ),
        sa.Column(
            "formula_version",
            sa.Integer(),
            server_default=sa.text("1"),
            nullable=False,
        ),
        sa.Column("revenue", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("parent_net_profit", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("deducted_net_profit", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("operating_cash_flow", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("free_cash_flow", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("revenue_yoy", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("parent_net_profit_yoy", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("gross_margin", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("net_margin", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("roe", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("roic", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("asset_turnover", sa.Numeric(precision=12, scale=6), nullable=True),
        sa.Column("equity_multiplier", sa.Numeric(precision=12, scale=6), nullable=True),
        sa.Column("debt_to_asset", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("ocf_to_net_profit", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("goodwill_to_equity", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("current_ratio", sa.Numeric(precision=12, scale=6), nullable=True),
        sa.Column("health_score", sa.SmallInteger(), nullable=True),
        sa.Column("health_grade", sa.String(length=16), nullable=True),
        sa.Column(
            "risk_flags",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "extra_metrics",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "period_scope IN ('FY', 'SINGLE_Q', 'TTM', 'CUMULATIVE')",
            name="ck_financial_metrics_period_scope",
        ),
        sa.CheckConstraint(
            "report_template IN ('GENERAL', 'BANK', 'SECURITIES', 'INSURANCE')",
            name="ck_financial_metrics_report_template",
        ),
        sa.CheckConstraint(
            "health_score IS NULL OR (health_score >= 0 AND health_score <= 100)",
            name="ck_financial_metrics_health_score_range",
        ),
        sa.CheckConstraint(
            "health_grade IS NULL OR health_grade IN ('STRONG', 'NEUTRAL', 'CAUTION', 'RISK')",
            name="ck_financial_metrics_health_grade",
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["market.assets.asset_id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("asset_id", "period_scope", "report_date"),
        schema="market",
    )
    op.create_index(
        "ix_financial_metrics_asset_scope_date",
        "financial_metrics",
        ["asset_id", "period_scope", sa.text("report_date DESC")],
        unique=False,
        schema="market",
    )
    op.create_index(
        "ix_financial_metrics_scope_date",
        "financial_metrics",
        ["period_scope", sa.text("report_date DESC")],
        unique=False,
        schema="market",
    )

    op.drop_constraint(
        "ck_sync_states_data_type",
        "sync_states",
        schema="market",
        type_="check",
    )
    op.create_check_constraint(
        "ck_sync_states_data_type",
        "sync_states",
        (
            "data_type IN ("
            "'ASSET_LIST', 'DAILY_QUOTE', 'VALUATION', "
            "'FINANCIAL_STATEMENT', 'REVENUE_BREAKDOWN', 'DIVIDEND'"
            ")"
        ),
        schema="market",
    )


def downgrade() -> None:
    """回滚财报相关表与 sync_states 枚举约束。"""
    op.drop_constraint(
        "ck_sync_states_data_type",
        "sync_states",
        schema="market",
        type_="check",
    )
    op.create_check_constraint(
        "ck_sync_states_data_type",
        "sync_states",
        "data_type IN ('ASSET_LIST', 'DAILY_QUOTE', 'VALUATION')",
        schema="market",
    )

    op.drop_index(
        "ix_financial_metrics_scope_date",
        table_name="financial_metrics",
        schema="market",
    )
    op.drop_index(
        "ix_financial_metrics_asset_scope_date",
        table_name="financial_metrics",
        schema="market",
    )
    op.drop_table("financial_metrics", schema="market")

    op.drop_index(
        "ix_financial_statements_announce",
        table_name="financial_statements",
        schema="market",
    )
    op.drop_index(
        "ix_financial_statements_asset_date",
        table_name="financial_statements",
        schema="market",
    )
    op.drop_table("financial_statements", schema="market")
