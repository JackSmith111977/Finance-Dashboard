"""个人买卖操作记录（原始未复权成交价）REST 契约模型。"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr

TradeSide = Literal["BUY", "SELL"]


class TradeRecordDTO(BaseModel):
    """单笔买卖操作记录输出模型。"""

    id: int
    asset_id: str
    side: TradeSide
    trade_date: date
    price: DecimalStr
    quantity: DecimalStr | None = None
    fee: DecimalStr | None = None
    note: str | None = None
    created_at: datetime


class TradeRecordSummaryDTO(BaseModel):
    """标的买卖记录统计摘要。"""

    buy_count: int = 0
    sell_count: int = 0
    last_trade_date: date | None = None


class TradeRecordListResponse(BaseModel):
    """标的买卖记录列表响应。"""

    items: list[TradeRecordDTO] = Field(default_factory=list)
    summary: TradeRecordSummaryDTO


class TradeRecordCreateRequest(BaseModel):
    """新增买卖记录请求载荷。"""

    side: TradeSide
    trade_date: date
    price: Decimal = Field(..., gt=0)
    quantity: Decimal | None = Field(default=None, gt=0)
    fee: Decimal | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=500)
    confirm_out_of_range: bool = False


class TradeRecordUpdateRequest(BaseModel):
    """局部编辑买卖记录请求载荷（显式传 null 可清空可选字段）。"""

    side: TradeSide | None = None
    trade_date: date | None = None
    price: Decimal | None = Field(default=None, gt=0)
    quantity: Decimal | None = Field(default=None, gt=0)
    fee: Decimal | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=500)
    confirm_out_of_range: bool = False
