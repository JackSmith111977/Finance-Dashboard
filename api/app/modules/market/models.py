"""日线行情与日度估值合表 ORM 模型定义（market Schema）。"""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Index, Numeric, String, func, text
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
