"""为 workspace.user_asset_meta 增加 price_levels JSONB 列以持久化水平支撑/压力线

Revision ID: 20261214_0003
Revises: 20261210_0002
Create Date: 2026-12-14 17:20:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261214_0003"
down_revision: str | Sequence[str] | None = "20261210_0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """新增 price_levels JSONB 列（默认空数组）。"""
    op.add_column(
        "user_asset_meta",
        sa.Column(
            "price_levels",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        schema="workspace",
    )


def downgrade() -> None:
    """移除 price_levels 列。"""
    op.drop_column("user_asset_meta", "price_levels", schema="workspace")
