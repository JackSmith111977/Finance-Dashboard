"""新增 market.revenue_breakdowns 与 market.dividends 表（Slice 2 v0.2.1）

Revision ID: 20261223_0006
Revises: 20261218_0005
Create Date: 2026-12-23 16:20:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261223_0006"
down_revision: str | Sequence[str] | None = "20261218_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """新建主营构成表与分红送配表（market.sync_states 已于 0005 包含对应枚举）。"""
    op.create_table(
        "revenue_breakdowns",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column("category_type", sa.String(length=16), nullable=False),
        sa.Column("item_name", sa.String(length=128), nullable=False),
        sa.Column("revenue", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("cost", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("revenue_ratio", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("gross_margin", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column(
            "currency",
            sa.String(length=8),
            server_default=sa.text("'CNY'"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "category_type IN ('PRODUCT', 'INDUSTRY', 'REGION')",
            name="ck_revenue_breakdowns_category_type",
        ),
        sa.CheckConstraint(
            "currency IN ('CNY', 'HKD', 'USD')",
            name="ck_revenue_breakdowns_currency",
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["market.assets.asset_id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "asset_id",
            "report_date",
            "category_type",
            "item_name",
            name="uq_revenue_breakdowns_key",
        ),
        schema="market",
    )
    op.create_index(
        "ix_revenue_breakdowns_lookup",
        "revenue_breakdowns",
        ["asset_id", sa.text("report_date DESC"), "category_type"],
        unique=False,
        schema="market",
    )

    op.create_table(
        "dividends",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("report_date", sa.Date(), nullable=True),
        sa.Column("announce_date", sa.Date(), nullable=True),
        sa.Column("record_date", sa.Date(), nullable=True),
        sa.Column("ex_dividend_date", sa.Date(), nullable=True),
        sa.Column("pay_date", sa.Date(), nullable=True),
        sa.Column("event_type", sa.String(length=16), nullable=False),
        sa.Column("cash_dividend_per_share", sa.Numeric(precision=16, scale=6), nullable=True),
        sa.Column("bonus_share_per_10", sa.Numeric(precision=12, scale=4), nullable=True),
        sa.Column("transfer_share_per_10", sa.Numeric(precision=12, scale=4), nullable=True),
        sa.Column("plan_desc", sa.String(length=255), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column(
            "currency",
            sa.String(length=8),
            server_default=sa.text("'CNY'"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "event_type IN ('CASH', 'BONUS', 'MIXED', 'ETF_CASH')",
            name="ck_dividends_event_type",
        ),
        sa.CheckConstraint(
            "currency IN ('CNY', 'HKD', 'USD')",
            name="ck_dividends_currency",
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["market.assets.asset_id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "asset_id",
            "ex_dividend_date",
            "report_date",
            "event_type",
            name="uq_dividends_event",
            postgresql_nulls_not_distinct=True,
        ),
        schema="market",
    )
    op.create_index(
        "ix_dividends_asset_ex_date",
        "dividends",
        ["asset_id", sa.text("ex_dividend_date DESC")],
        unique=False,
        schema="market",
    )


def downgrade() -> None:
    """回滚主营构成表与分红送配表。"""
    op.drop_index(
        "ix_dividends_asset_ex_date",
        table_name="dividends",
        schema="market",
    )
    op.drop_table("dividends", schema="market")

    op.drop_index(
        "ix_revenue_breakdowns_lookup",
        table_name="revenue_breakdowns",
        schema="market",
    )
    op.drop_table("revenue_breakdowns", schema="market")
