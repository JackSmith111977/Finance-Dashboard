"""手动同步与域名熔断运维 API 路由。"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query, status

from app.core.database import DbSession
from app.modules.sync.schemas import (
    BreakerStateDTO,
    SyncLogsResponse,
    SyncStatusResponse,
    SyncTriggerRequest,
    SyncTriggerResponse,
)
from app.modules.sync.service import (
    get_sync_logs,
    get_sync_status,
    reset_sync_breaker,
    trigger_sync,
)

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


@router.get(
    "/logs",
    response_model=SyncLogsResponse,
    summary="倒序查询结构化同步与告警日志（默认屏蔽常规 HTTP 探活噪声）",
)
async def api_get_sync_logs(
    stream: Literal["app", "error"] = Query(default="app"),
    level: Literal["ALL", "INFO", "WARNING", "ERROR"] = Query(default="ALL"),
    category: Literal["ALL", "sync", "provider", "breaker", "http", "scheduler"] = Query(
        default="ALL"
    ),
    exclude_routine_http: bool = Query(default=True),
    q: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=300),
) -> SyncLogsResponse:
    """从已脱敏 JSONL 日志尾部检索核心同步、上游重试、熔断迁移与慢请求日志。"""
    return get_sync_logs(
        stream=stream,
        level=level,
        category=category,
        exclude_routine_http=exclude_routine_http,
        q=q,
        limit=limit,
    )


@router.post(
    "/breakers/{domain}/reset",
    response_model=BreakerStateDTO,
    summary="手动重置指定外部数据源域名熔断器",
)
async def api_reset_breaker(domain: str) -> BreakerStateDTO:
    """将指定域名桶恢复为 CLOSED；未知域名返回 404 BREAKER_DOMAIN_NOT_FOUND。"""
    return reset_sync_breaker(domain)
