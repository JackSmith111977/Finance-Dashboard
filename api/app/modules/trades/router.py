"""个人买卖记录 CRUD API 路由。"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response, status

from app.core.database import DbSession
from app.modules.trades.schemas import (
    TradeRecordCreateRequest,
    TradeRecordDTO,
    TradeRecordListResponse,
    TradeRecordUpdateRequest,
)
from app.modules.trades.service import (
    create_asset_trade,
    delete_trade_record,
    list_asset_trades,
    update_trade_record,
)

router = APIRouter(tags=["trades"])


@router.get(
    "/assets/{asset_id}/trades",
    response_model=TradeRecordListResponse,
    summary="查询单只标的跨分组共享的个人买卖操作记录",
)
async def api_list_asset_trades(
    asset_id: str,
    db: DbSession,
    start_date: Annotated[date | None, Query(description="起始交易日期")] = None,
    end_date: Annotated[date | None, Query(description="截止交易日期")] = None,
    side: Literal["BUY", "SELL"] | None = Query(default=None, description="买卖方向过滤"),
) -> TradeRecordListResponse:
    """按日期倒序返回买卖记录清单及统计摘要。"""
    return list_asset_trades(
        db,
        asset_id=asset_id,
        start_date=start_date,
        end_date=end_date,
        side=side,
    )


@router.post(
    "/assets/{asset_id}/trades",
    response_model=TradeRecordDTO,
    status_code=status.HTTP_201_CREATED,
    summary="新增单笔买卖记录（含未来日期及未复权三层价格校验）",
)
async def api_create_asset_trade(
    asset_id: str,
    payload: TradeRecordCreateRequest,
    db: DbSession,
) -> TradeRecordDTO:
    """校验日期及当日未复权价格区间并持久化买入/卖出记录。"""
    return create_asset_trade(db, asset_id=asset_id, payload=payload)


@router.patch(
    "/trades/{trade_id}",
    response_model=TradeRecordDTO,
    summary="局部编辑指定买卖记录（传 null 清空可选字段）",
)
async def api_update_trade_record(
    trade_id: int,
    payload: TradeRecordUpdateRequest,
    db: DbSession,
) -> TradeRecordDTO:
    """局部编辑记录并重跑未来日期及未复权价格区间校验。"""
    return update_trade_record(db, trade_id=trade_id, payload=payload)


@router.delete(
    "/trades/{trade_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除指定买卖记录",
)
async def api_delete_trade_record(
    trade_id: int,
    db: DbSession,
) -> Response:
    """删除记录；若不存在返回 404 TRADE_RECORD_NOT_FOUND。"""
    delete_trade_record(db, trade_id=trade_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
