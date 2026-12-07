"""初始化 PostgreSQL 双 Schema：market 与 workspace

Revision ID: 20261207_0001
Revises:
Create Date: 2026-12-07 17:15:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261207_0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """创建客观金融数据 Schema (market) 与个人业务数据 Schema (workspace)。"""
    op.execute("CREATE SCHEMA IF NOT EXISTS market;")
    op.execute("CREATE SCHEMA IF NOT EXISTS workspace;")


def downgrade() -> None:
    """为防止误删已存个人资产与业务数据，初始化 Schema 回滚保留空操作。"""
    pass
