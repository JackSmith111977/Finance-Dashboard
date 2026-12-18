"""标的主数据与同步水位 ORM 模型定义（market Schema）。"""

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Asset(Base):
    """全站唯一标的主数据实体（market.assets）。"""

    __tablename__ = "assets"
    __table_args__ = (
        UniqueConstraint("market", "asset_type", "symbol", name="uq_assets_market_type_symbol"),
        CheckConstraint("market IN ('CN', 'HK', 'US', 'GLOBAL')", name="ck_assets_market"),
        CheckConstraint(
            "asset_type IN ('STOCK', 'ETF', 'INDEX', 'FUND', 'BOND', 'CASH')",
            name="ck_assets_asset_type",
        ),
        CheckConstraint(
            "report_template IN ('GENERAL', 'BANK', 'SECURITIES', 'INSURANCE', 'NONE')",
            name="ck_assets_report_template",
        ),
        Index("ix_assets_type_active", "asset_type", "is_active"),
        Index("ix_assets_symbol", "symbol"),
        Index("ix_assets_pinyin", "pinyin"),
        {"schema": "market"},
    )

    asset_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    market: Mapped[str] = mapped_column(String(16), nullable=False)
    exchange: Mapped[str | None] = mapped_column(String(16), nullable=True)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    pinyin: Mapped[str | None] = mapped_column(String(64), nullable=True)
    asset_type: Mapped[str] = mapped_column(String(16), nullable=False)
    report_template: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="NONE",
        server_default=text("'NONE'"),
    )
    industry_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    industry_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    currency: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
        default="CNY",
        server_default=text("'CNY'"),
    )
    list_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    extra: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class SyncState(Base):
    """标的/市场数据同步水位与退避冷却状态（market.sync_states）。"""

    __tablename__ = "sync_states"
    __table_args__ = (
        CheckConstraint(
            (
                "data_type IN ("
                "'ASSET_LIST', 'DAILY_QUOTE', 'VALUATION', "
                "'FINANCIAL_STATEMENT', 'REVENUE_BREAKDOWN', 'DIVIDEND'"
                ")"
            ),
            name="ck_sync_states_data_type",
        ),
        CheckConstraint(
            "status IN ('IDLE', 'RUNNING', 'SUCCESS', 'FAILED')",
            name="ck_sync_states_status",
        ),
        CheckConstraint("retry_count >= 0", name="ck_sync_states_retry_non_neg"),
        {"schema": "market"},
    )

    target_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    data_type: Mapped[str] = mapped_column(String(32), primary_key=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    watermark_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="IDLE",
        server_default=text("'IDLE'"),
    )
    retry_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    last_attempt_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_success_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
