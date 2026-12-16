"""日线行情、日度估值与成分股穿透 ORM 模型定义（market Schema）。"""

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class DailyQuote(Base):
    """未复权日线 OHLCV + 复权因子 + 日度估值合表（market.daily_quotes）。"""

    __tablename__ = "daily_quotes"
    __table_args__ = (
        Index("ix_daily_quotes_asset_date_desc", "asset_id", text("trade_date DESC")),
        Index("ix_daily_quotes_trade_date", "trade_date"),
        {"schema": "market"},
    )

    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="CASCADE"),
        primary_key=True,
    )
    trade_date: Mapped[date] = mapped_column(Date, primary_key=True)
    open: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    high: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    low: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    close: Mapped[Decimal] = mapped_column(Numeric(20, 4), nullable=False)
    prev_close: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    change_pct: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    volume: Mapped[Decimal | None] = mapped_column(Numeric(24, 4), nullable=True)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(24, 4), nullable=True)
    turnover_rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    adj_factor: Mapped[Decimal] = mapped_column(
        Numeric(20, 8),
        nullable=False,
        default=Decimal("1"),
        server_default=text("1"),
    )
    pe_ttm: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    pb: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    ps_ttm: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    dividend_yield: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    total_market_cap: Mapped[Decimal | None] = mapped_column(Numeric(24, 4), nullable=True)
    circulating_market_cap: Mapped[Decimal | None] = mapped_column(Numeric(24, 4), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class AssetConstituent(Base):
    """ETF / 指数成分股权重及穿透配置表（market.asset_constituents）。"""

    __tablename__ = "asset_constituents"
    __table_args__ = (
        UniqueConstraint(
            "asset_id",
            "as_of_date",
            "source_type",
            "constituent_symbol",
            name="uq_asset_constituents_key",
        ),
        CheckConstraint(
            "source_type IN ('ETF_PCF', 'ETF_QUARTERLY', 'INDEX_WEIGHT')",
            name="ck_asset_constituents_source_type",
        ),
        Index(
            "ix_asset_constituents_lookup",
            "asset_id",
            "source_type",
            text("as_of_date DESC"),
        ),
        {"schema": "market"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="CASCADE"),
        nullable=False,
    )
    constituent_asset_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    constituent_symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    constituent_name: Mapped[str] = mapped_column(String(128), nullable=False)
    weight: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), nullable=True)
    shares: Mapped[Decimal | None] = mapped_column(Numeric(24, 4), nullable=True)
    industry_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_type: Mapped[str] = mapped_column(String(24), nullable=False)
    as_of_date: Mapped[date] = mapped_column(Date, nullable=False)
    extra: Mapped[dict[str, Any]] = mapped_column(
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
