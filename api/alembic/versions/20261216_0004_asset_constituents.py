"""新增 market.asset_constituents 成分股权重与穿透配置表

Revision ID: 20261216_0004
Revises: 20261214_0003
Create Date: 2026-12-16 17:55:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261216_0004"
down_revision: str | Sequence[str] | None = "20261214_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """在 market Schema 下创建 asset_constituents 表与联合唯一索引。"""
    op.create_table(
        "asset_constituents",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("asset_id", sa.String(length=32), nullable=False),
        sa.Column("constituent_asset_id", sa.String(length=32), nullable=True),
        sa.Column("constituent_symbol", sa.String(length=32), nullable=False),
        sa.Column("constituent_name", sa.String(length=128), nullable=False),
        sa.Column("weight", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("shares", sa.Numeric(precision=24, scale=4), nullable=True),
        sa.Column("industry_name", sa.String(length=64), nullable=True),
        sa.Column("source_type", sa.String(length=24), nullable=False),
        sa.Column("as_of_date", sa.Date(), nullable=False),
        sa.Column(
            "extra",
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
            "source_type IN ('ETF_PCF', 'ETF_QUARTERLY', 'INDEX_WEIGHT')",
            name="ck_asset_constituents_source_type",
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["market.assets.asset_id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "asset_id",
            "as_of_date",
            "source_type",
            "constituent_symbol",
            name="uq_asset_constituents_key",
        ),
        schema="market",
    )
    op.create_index(
        "ix_asset_constituents_lookup",
        "asset_constituents",
        ["asset_id", "source_type", sa.text("as_of_date DESC")],
        unique=False,
        schema="market",
    )


def downgrade() -> None:
    """删除 market.asset_constituents 表与索引。"""
    op.drop_index(
        "ix_asset_constituents_lookup",
        table_name="asset_constituents",
        schema="market",
    )
    op.drop_table("asset_constituents", schema="market")
