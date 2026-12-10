"""创建自选观测模块 7 张核心表并初始化默认分组

Revision ID: 20261210_0002
Revises: 20261207_0001
Create Date: 2026-12-10 15:56:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261210_0002"
down_revision: str | Sequence[str] | None = "20261207_0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """创建 market 与 workspace 下 7 张核心表及约束索引，并初始化默认分组。"""
    op.create_table(
        "assets",
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("market", sa.String(length=16), nullable=False),
        sa.Column("exchange", sa.String(length=16), nullable=True),
        sa.Column("symbol", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("pinyin", sa.String(length=64), nullable=True),
        sa.Column("asset_type", sa.String(length=16), nullable=False),
        sa.Column(
            "report_template",
            sa.String(length=16),
            server_default=sa.text("'NONE'"),
            nullable=False,
        ),
        sa.Column("industry_code", sa.String(length=32), nullable=True),
        sa.Column("industry_name", sa.String(length=64), nullable=True),
        sa.Column("currency", sa.String(length=8), server_default=sa.text("'CNY'"), nullable=False),
        sa.Column("list_date", sa.Date(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "extra",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("market IN ('CN', 'HK', 'US', 'GLOBAL')", name="ck_assets_market"),
        sa.CheckConstraint(
            "asset_type IN ('STOCK', 'ETF', 'INDEX', 'FUND', 'BOND', 'CASH')",
            name="ck_assets_asset_type",
        ),
        sa.CheckConstraint(
            "report_template IN ('GENERAL', 'BANK', 'SECURITIES', 'INSURANCE', 'NONE')",
            name="ck_assets_report_template",
        ),
        sa.PrimaryKeyConstraint("asset_id"),
        sa.UniqueConstraint("market", "asset_type", "symbol", name="uq_assets_market_type_symbol"),
        schema="market",
    )
    op.create_index("ix_assets_pinyin", "assets", ["pinyin"], unique=False, schema="market")
    op.create_index("ix_assets_symbol", "assets", ["symbol"], unique=False, schema="market")
    op.create_index(
        "ix_assets_type_active",
        "assets",
        ["asset_type", "is_active"],
        unique=False,
        schema="market",
    )

    op.create_table(
        "sync_states",
        sa.Column("target_key", sa.String(length=64), nullable=False),
        sa.Column("data_type", sa.String(length=32), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("watermark_date", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=16), server_default=sa.text("'IDLE'"), nullable=False),
        sa.Column("retry_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("last_attempt_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "data_type IN ('ASSET_LIST', 'DAILY_QUOTE', 'VALUATION')",
            name="ck_sync_states_data_type",
        ),
        sa.CheckConstraint(
            "status IN ('IDLE', 'RUNNING', 'SUCCESS', 'FAILED')",
            name="ck_sync_states_status",
        ),
        sa.CheckConstraint("retry_count >= 0", name="ck_sync_states_retry_non_neg"),
        sa.PrimaryKeyConstraint("target_key", "data_type"),
        schema="market",
    )

    op.create_table(
        "daily_quotes",
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("trade_date", sa.Date(), nullable=False),
        sa.Column("open", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("high", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("low", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("close", sa.Numeric(precision=20, scale=4), nullable=False),
        sa.Column("prev_close", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("change_pct", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("volume", sa.Numeric(precision=24, scale=4), nullable=True),
        sa.Column("amount", sa.Numeric(precision=24, scale=4), nullable=True),
        sa.Column("turnover_rate", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column(
            "adj_factor",
            sa.Numeric(precision=20, scale=8),
            server_default=sa.text("1"),
            nullable=False,
        ),
        sa.Column("pe_ttm", sa.Numeric(precision=16, scale=4), nullable=True),
        sa.Column("pb", sa.Numeric(precision=16, scale=4), nullable=True),
        sa.Column("ps_ttm", sa.Numeric(precision=16, scale=4), nullable=True),
        sa.Column("dividend_yield", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("total_market_cap", sa.Numeric(precision=24, scale=4), nullable=True),
        sa.Column("circulating_market_cap", sa.Numeric(precision=24, scale=4), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["asset_id"], ["market.assets.asset_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("asset_id", "trade_date"),
        schema="market",
    )
    op.create_index(
        "ix_daily_quotes_asset_date_desc",
        "daily_quotes",
        ["asset_id", sa.text("trade_date DESC")],
        unique=False,
        schema="market",
    )
    op.create_index(
        "ix_daily_quotes_trade_date",
        "daily_quotes",
        ["trade_date"],
        unique=False,
        schema="market",
    )

    op.create_table(
        "watchlists",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column(
            "user_id",
            sa.String(length=64),
            server_default=sa.text("'default'"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=True),
        sa.Column("is_default", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "name", name="uq_watchlists_user_name"),
        schema="workspace",
    )
    op.create_index(
        "uq_watchlists_user_default",
        "watchlists",
        ["user_id"],
        unique=True,
        schema="workspace",
        postgresql_where=sa.text("is_default = true"),
    )

    op.create_table(
        "watchlist_items",
        sa.Column("watchlist_id", sa.BigInteger(), nullable=False),
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column(
            "user_id",
            sa.String(length=64),
            server_default=sa.text("'default'"),
            nullable=False,
        ),
        sa.Column("sort_order", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column(
            "added_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["asset_id"], ["market.assets.asset_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["watchlist_id"],
            ["workspace.watchlists.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("watchlist_id", "asset_id"),
        schema="workspace",
    )
    op.create_index(
        "ix_watchlist_items_user_asset",
        "watchlist_items",
        ["user_id", "asset_id"],
        unique=False,
        schema="workspace",
    )
    op.create_index(
        "ix_watchlist_items_watchlist_order",
        "watchlist_items",
        ["watchlist_id", "sort_order"],
        unique=False,
        schema="workspace",
    )

    op.create_table(
        "user_asset_meta",
        sa.Column(
            "user_id",
            sa.String(length=64),
            server_default=sa.text("'default'"),
            nullable=False,
        ),
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column(
            "tags",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("target_buy_price", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("target_sell_price", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column(
            "alert_rules",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "target_buy_price IS NULL OR target_buy_price > 0",
            name="ck_user_asset_meta_buy_pos",
        ),
        sa.CheckConstraint(
            "target_sell_price IS NULL OR target_sell_price > 0",
            name="ck_user_asset_meta_sell_pos",
        ),
        sa.ForeignKeyConstraint(["asset_id"], ["market.assets.asset_id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("user_id", "asset_id"),
        schema="workspace",
    )
    op.create_index(
        "ix_user_asset_meta_tags_gin",
        "user_asset_meta",
        ["tags"],
        unique=False,
        schema="workspace",
        postgresql_using="gin",
        postgresql_ops={"tags": "jsonb_path_ops"},
    )

    op.create_table(
        "trade_records",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column(
            "user_id",
            sa.String(length=64),
            server_default=sa.text("'default'"),
            nullable=False,
        ),
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("side", sa.String(length=8), nullable=False),
        sa.Column("trade_date", sa.Date(), nullable=False),
        sa.Column("price", sa.Numeric(precision=20, scale=4), nullable=False),
        sa.Column("quantity", sa.Numeric(precision=20, scale=4), nullable=True),
        sa.Column("fee", sa.Numeric(precision=16, scale=4), nullable=True),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("side IN ('BUY', 'SELL')", name="ck_trade_records_side"),
        sa.CheckConstraint("price > 0", name="ck_trade_records_price_pos"),
        sa.CheckConstraint(
            "quantity IS NULL OR quantity > 0",
            name="ck_trade_records_qty_pos",
        ),
        sa.CheckConstraint("fee IS NULL OR fee >= 0", name="ck_trade_records_fee_non_neg"),
        sa.ForeignKeyConstraint(["asset_id"], ["market.assets.asset_id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        schema="workspace",
    )
    op.create_index(
        "ix_trade_records_user_asset_date_desc",
        "trade_records",
        ["user_id", "asset_id", sa.text("trade_date DESC"), sa.text("id DESC")],
        unique=False,
        schema="workspace",
    )

    op.execute(
        """
        INSERT INTO workspace.watchlists (user_id, name, description, is_default, sort_order)
        SELECT 'default', '默认自选', '系统默认观察分组', true, 0
        WHERE NOT EXISTS (
            SELECT 1 FROM workspace.watchlists WHERE user_id = 'default' AND is_default = true
        );
        """
    )


def downgrade() -> None:
    """按外键依赖逆序清理自选观测核心表。"""
    op.drop_index(
        "ix_trade_records_user_asset_date_desc",
        table_name="trade_records",
        schema="workspace",
    )
    op.drop_table("trade_records", schema="workspace")

    op.drop_index(
        "ix_user_asset_meta_tags_gin",
        table_name="user_asset_meta",
        schema="workspace",
    )
    op.drop_table("user_asset_meta", schema="workspace")

    op.drop_index(
        "ix_watchlist_items_watchlist_order",
        table_name="watchlist_items",
        schema="workspace",
    )
    op.drop_index(
        "ix_watchlist_items_user_asset",
        table_name="watchlist_items",
        schema="workspace",
    )
    op.drop_table("watchlist_items", schema="workspace")

    op.drop_index(
        "uq_watchlists_user_default",
        table_name="watchlists",
        schema="workspace",
    )
    op.drop_table("watchlists", schema="workspace")

    op.drop_index("ix_daily_quotes_trade_date", table_name="daily_quotes", schema="market")
    op.drop_index("ix_daily_quotes_asset_date_desc", table_name="daily_quotes", schema="market")
    op.drop_table("daily_quotes", schema="market")

    op.drop_table("sync_states", schema="market")

    op.drop_index("ix_assets_type_active", table_name="assets", schema="market")
    op.drop_index("ix_assets_symbol", table_name="assets", schema="market")
    op.drop_index("ix_assets_pinyin", table_name="assets", schema="market")
    op.drop_table("assets", schema="market")
