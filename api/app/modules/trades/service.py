"""个人买卖记录 CRUD 与未复权三层价格校验业务逻辑层。"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError, ValidationAppError
from app.modules.assets.models import Asset
from app.modules.market.helpers import DEFAULT_USER_ID
from app.modules.market.models import DailyQuote
from app.modules.trades.schemas import (
    TradeRecordCreateRequest,
    TradeRecordDTO,
    TradeRecordListResponse,
    TradeRecordSummaryDTO,
    TradeRecordUpdateRequest,
    TradeSide,
)
from app.modules.watchlist.models import TradeRecord

EXTREME_LOW_RATIO = Decimal("0.5")
EXTREME_HIGH_RATIO = Decimal("2.0")


def _to_trade_dto(rec: TradeRecord) -> TradeRecordDTO:
    return TradeRecordDTO(
        id=rec.id,
        asset_id=rec.asset_id,
        side=cast(TradeSide, rec.side),
        trade_date=rec.trade_date,
        price=rec.price,
        quantity=rec.quantity,
        fee=rec.fee,
        note=rec.note,
        created_at=rec.created_at,
    )


def _validate_trade_date_and_unadjusted_price(
    db: Session,
    *,
    asset_id: str,
    trade_date: date,
    price: Decimal,
    confirm_out_of_range: bool,
) -> None:
    today = date.today()
    if trade_date > today:
        raise ValidationAppError(
            "TRADE_DATE_IN_FUTURE",
            f"买卖交易日期 {trade_date.isoformat()} 不能晚于今日",
            detail={"trade_date": trade_date.isoformat(), "today": today.isoformat()},
        )

    quote = db.get(DailyQuote, (asset_id, trade_date))
    if quote is None or quote.low is None or quote.high is None:
        return

    extreme_low = quote.low * EXTREME_LOW_RATIO
    extreme_high = quote.high * EXTREME_HIGH_RATIO
    detail = {
        "trade_date": trade_date.isoformat(),
        "price": str(price),
        "low": str(quote.low),
        "high": str(quote.high),
    }
    if price < extreme_low or price > extreme_high:
        raise ValidationAppError(
            "PRICE_EXTREME_OUTLIER",
            "成交价严重偏离当日未复权行情合理阈值（[low×0.5, high×2.0]），禁止写入",
            detail=detail,
        )
    if (price < quote.low or price > quote.high) and not confirm_out_of_range:
        raise ValidationAppError(
            "PRICE_OUT_OF_DAILY_RANGE",
            "成交价超出当日未复权 [low, high] 区间，请确认后再次提交",
            detail=detail,
        )


def list_asset_trades(
    db: Session,
    *,
    asset_id: str,
    start_date: date | None = None,
    end_date: date | None = None,
    side: Literal["BUY", "SELL"] | None = None,
    user_id: str = DEFAULT_USER_ID,
) -> TradeRecordListResponse:
    """按 trade_date DESC, id DESC 查询标的个人买卖记录及统计摘要。"""
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    conditions = [
        TradeRecord.user_id == user_id,
        TradeRecord.asset_id == asset_id,
    ]
    if start_date is not None:
        conditions.append(TradeRecord.trade_date >= start_date)
    if end_date is not None:
        conditions.append(TradeRecord.trade_date <= end_date)
    if side is not None:
        conditions.append(TradeRecord.side == side)

    rows = list(
        db.scalars(
            select(TradeRecord)
            .where(*conditions)
            .order_by(TradeRecord.trade_date.desc(), TradeRecord.id.desc())
        ).all()
    )
    buy_count = sum(1 for r in rows if r.side == "BUY")
    sell_count = sum(1 for r in rows if r.side == "SELL")
    last_trade_date = max((r.trade_date for r in rows), default=None)

    return TradeRecordListResponse(
        items=[_to_trade_dto(r) for r in rows],
        summary=TradeRecordSummaryDTO(
            buy_count=buy_count,
            sell_count=sell_count,
            last_trade_date=last_trade_date,
        ),
    )


def create_asset_trade(
    db: Session,
    *,
    asset_id: str,
    payload: TradeRecordCreateRequest,
    user_id: str = DEFAULT_USER_ID,
) -> TradeRecordDTO:
    """创建单笔未复权买卖记录（执行三层价格与未来日期校验）。"""
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    _validate_trade_date_and_unadjusted_price(
        db,
        asset_id=asset_id,
        trade_date=payload.trade_date,
        price=payload.price,
        confirm_out_of_range=payload.confirm_out_of_range,
    )

    rec = TradeRecord(
        user_id=user_id,
        asset_id=asset_id,
        side=payload.side,
        trade_date=payload.trade_date,
        price=payload.price,
        quantity=payload.quantity,
        fee=payload.fee,
        note=payload.note,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return _to_trade_dto(rec)


def update_trade_record(
    db: Session,
    *,
    trade_id: int,
    payload: TradeRecordUpdateRequest,
    user_id: str = DEFAULT_USER_ID,
) -> TradeRecordDTO:
    """局部编辑单笔买卖记录，支持显式 null 清空可选字段并复用三层校验。"""
    rec = db.scalar(
        select(TradeRecord).where(TradeRecord.id == trade_id, TradeRecord.user_id == user_id)
    )
    if rec is None:
        raise NotFoundError(
            "TRADE_RECORD_NOT_FOUND",
            f"未找到指定买卖记录：{trade_id}",
            detail={"trade_id": trade_id},
        )

    fields = payload.model_fields_set
    next_side = payload.side if "side" in fields and payload.side is not None else rec.side
    next_date = (
        payload.trade_date
        if "trade_date" in fields and payload.trade_date is not None
        else rec.trade_date
    )
    next_price = payload.price if "price" in fields and payload.price is not None else rec.price

    _validate_trade_date_and_unadjusted_price(
        db,
        asset_id=rec.asset_id,
        trade_date=next_date,
        price=next_price,
        confirm_out_of_range=payload.confirm_out_of_range,
    )

    rec.side = next_side
    rec.trade_date = next_date
    rec.price = next_price
    if "quantity" in fields:
        rec.quantity = payload.quantity
    if "fee" in fields:
        rec.fee = payload.fee
    if "note" in fields:
        rec.note = payload.note

    db.commit()
    db.refresh(rec)
    return _to_trade_dto(rec)


def delete_trade_record(
    db: Session,
    *,
    trade_id: int,
    user_id: str = DEFAULT_USER_ID,
) -> None:
    """删除指定买卖记录；不存在则返回 404 TRADE_RECORD_NOT_FOUND。"""
    rec = db.scalar(
        select(TradeRecord).where(TradeRecord.id == trade_id, TradeRecord.user_id == user_id)
    )
    if rec is None:
        raise NotFoundError(
            "TRADE_RECORD_NOT_FOUND",
            f"未找到指定买卖记录：{trade_id}",
            detail={"trade_id": trade_id},
        )
    db.delete(rec)
    db.commit()
