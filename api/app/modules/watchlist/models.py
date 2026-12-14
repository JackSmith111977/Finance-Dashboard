"""自选分组、观测元数据与买卖操作记录 ORM 模型定义（workspace Schema）。"""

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
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Watchlist(Base):
    """用户自选分组定义（workspace.watchlists）。"""

    __tablename__ = "watchlists"
    __table_args__ = (
        UniqueConstraint("user_id", "name", name="uq_watchlists_user_name"),
        Index(
            "uq_watchlists_user_default",
            "user_id",
            unique=True,
            postgresql_where=text("is_default = true"),
        ),
        {"schema": "workspace"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="default",
        server_default=text("'default'"),
    )
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_default: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    sort_order: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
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


class WatchlistItem(Base):
    """自选分组与标的纯关联排序表（workspace.watchlist_items）。"""

    __tablename__ = "watchlist_items"
    __table_args__ = (
        Index("ix_watchlist_items_user_asset", "user_id", "asset_id"),
        Index("ix_watchlist_items_watchlist_order", "watchlist_id", "sort_order"),
        {"schema": "workspace"},
    )

    watchlist_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("workspace.watchlists.id", ondelete="CASCADE"),
        primary_key=True,
    )
    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    user_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="default",
        server_default=text("'default'"),
    )
    sort_order: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    added_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class UserAssetMeta(Base):
    """用户级标的观测元数据单一事实源（workspace.user_asset_meta）。"""

    __tablename__ = "user_asset_meta"
    __table_args__ = (
        CheckConstraint(
            "target_buy_price IS NULL OR target_buy_price > 0",
            name="ck_user_asset_meta_buy_pos",
        ),
        CheckConstraint(
            "target_sell_price IS NULL OR target_sell_price > 0",
            name="ck_user_asset_meta_sell_pos",
        ),
        Index(
            "ix_user_asset_meta_tags_gin",
            "tags",
            postgresql_using="gin",
            postgresql_ops={"tags": "jsonb_path_ops"},
        ),
        {"schema": "workspace"},
    )

    user_id: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
        default="default",
        server_default=text("'default'"),
    )
    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    tags: Mapped[list[dict[str, str]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_buy_price: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    target_sell_price: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    alert_rules: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    price_levels: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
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


class TradeRecord(Base):
    """个人标的买卖操作记录表（workspace.trade_records，统一存储原始未复权成交价）。"""

    __tablename__ = "trade_records"
    __table_args__ = (
        CheckConstraint("side IN ('BUY', 'SELL')", name="ck_trade_records_side"),
        CheckConstraint("price > 0", name="ck_trade_records_price_pos"),
        CheckConstraint("quantity IS NULL OR quantity > 0", name="ck_trade_records_qty_pos"),
        CheckConstraint("fee IS NULL OR fee >= 0", name="ck_trade_records_fee_non_neg"),
        Index(
            "ix_trade_records_user_asset_date_desc",
            "user_id",
            "asset_id",
            text("trade_date DESC"),
            text("id DESC"),
        ),
        {"schema": "workspace"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="default",
        server_default=text("'default'"),
    )
    asset_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("market.assets.asset_id", ondelete="RESTRICT"),
        nullable=False,
    )
    side: Mapped[str] = mapped_column(String(8), nullable=False)
    trade_date: Mapped[date] = mapped_column(Date, nullable=False)
    price: Mapped[Decimal] = mapped_column(Numeric(20, 4), nullable=False)
    quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    fee: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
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
