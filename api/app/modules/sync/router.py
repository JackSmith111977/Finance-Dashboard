"""手动同步与域名熔断运维 API 路由。"""

from __future__ import annotations

from fastapi import APIRouter, status

from app.core.database import DbSession
from app.modules.sync.schemas import (
    BreakerStateDTO,
    SyncStatusResponse,
    SyncTriggerRequest,
    SyncTriggerResponse,
)
from app.modules.sync.service import get_sync_status, reset_sync_breaker, trigger_sync

router = APIRouter(prefix="/sync", tags=["sync"])


@router.post(
    "/trigger",
    response_model=SyncTriggerResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="手动触发资产清单或自选池异步同步",
)
async def api_trigger_sync(
    payload: SyncTriggerRequest,
    db: DbSession,
) -> SyncTriggerResponse:
    """触发异步同步并遵循 L2 退避跳过（force=true 可跳过标的级退避）。"""
    return trigger_sync(db, payload)


@router.get(
    "/status",
    response_model=SyncStatusResponse,
    summary="查询数据同步最新交易日水位、运行任务及 6 域名熔断状态",
)
async def api_get_sync_status(db: DbSession) -> SyncStatusResponse:
    """返回同步面板所需全部水位与熔断信息。"""
    return get_sync_status(db)


@router.post(
    "/breakers/{domain}/reset",
    response_model=BreakerStateDTO,
    summary="手动重置指定外部数据源域名熔断器",
)
async def api_reset_breaker(domain: str) -> BreakerStateDTO:
    """将指定域名桶恢复为 CLOSED；未知域名返回 404 BREAKER_DOMAIN_NOT_FOUND。"""
    return reset_sync_breaker(domain)
