"""数据同步调度水位检查、L2 退避控制与熔断状态汇总逻辑。"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError, ValidationAppError
from app.core.logging import log_event
from app.core.resilience import breaker_registry, compute_l2_backoff_seconds
from app.modules.assets.models import Asset, SyncState
from app.modules.market.helpers import DEFAULT_USER_ID
from app.modules.market.models import DailyQuote
from app.modules.sync.schemas import (
    BreakerStateDTO,
    SyncFailureItemDTO,
    SyncRunningJobDTO,
    SyncStatusResponse,
    SyncTriggerRequest,
    SyncTriggerResponse,
)
from app.modules.watchlist.models import Watchlist, WatchlistItem

logger = logging.getLogger("app.sync")


def _resolve_sync_targets(
    db: Session,
    payload: SyncTriggerRequest,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> list[tuple[str, str]]:
    if payload.scope == "ASSET":
        if not payload.target_id:
            raise ValidationAppError("VALIDATION_ERROR", "scope=ASSET 时必须提供 target_id")
        asset = db.get(Asset, payload.target_id)
        if asset is None:
            raise NotFoundError(
                "ASSET_NOT_FOUND",
                f"未找到指定标的：{payload.target_id}",
                detail={"asset_id": payload.target_id},
            )
        return [(asset.asset_id, "DAILY_QUOTE")]

    if payload.scope == "WATCHLIST":
        if not payload.target_id:
            raise ValidationAppError("VALIDATION_ERROR", "scope=WATCHLIST 时必须提供 target_id")
        try:
            watchlist_id = int(payload.target_id)
        except ValueError as exc:
            raise ValidationAppError(
                "VALIDATION_ERROR",
                f"非法自选分组 ID：{payload.target_id}",
            ) from exc
        wl = db.scalar(
            select(Watchlist).where(Watchlist.id == watchlist_id, Watchlist.user_id == user_id)
        )
        if wl is None:
            raise NotFoundError(
                "WATCHLIST_NOT_FOUND",
                f"未找到指定自选分组：{watchlist_id}",
                detail={"watchlist_id": watchlist_id},
            )
        asset_ids = list(
            db.scalars(
                select(WatchlistItem.asset_id)
                .where(WatchlistItem.watchlist_id == watchlist_id)
                .order_by(WatchlistItem.sort_order.asc())
            ).all()
        )
        return [(aid, "DAILY_QUOTE") for aid in asset_ids]

    if payload.scope == "WATCHED_POOL":
        asset_ids = list(
            db.scalars(
                select(WatchlistItem.asset_id).where(WatchlistItem.user_id == user_id).distinct()
            ).all()
        )
        return [(aid, "DAILY_QUOTE") for aid in asset_ids]

    return [("CN_ALL", "ASSET_LIST")]


def trigger_sync(
    db: Session,
    payload: SyncTriggerRequest,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> SyncTriggerResponse:
    """校验 L2 标的级退避窗口并将待同步目标登记为排队任务。"""
    targets = _resolve_sync_targets(db, payload, user_id=user_id)
    now = datetime.now(UTC)
    queued_count = 0
    skipped_cooldown_count = 0

    for target_key, data_type in targets:
        state = db.get(SyncState, (target_key, data_type))
        if (
            not payload.force
            and state is not None
            and state.status == "FAILED"
            and state.last_attempt_at is not None
        ):
            last_attempt = state.last_attempt_at
            if last_attempt.tzinfo is None:
                last_attempt = last_attempt.replace(tzinfo=UTC)
            backoff_sec = compute_l2_backoff_seconds(state.retry_count)
            elapsed_sec = (now - last_attempt).total_seconds()
            if elapsed_sec < backoff_sec:
                skipped_cooldown_count += 1
                continue

        if state is None:
            state = SyncState(
                target_key=target_key,
                data_type=data_type,
                provider="akshare",
                status="IDLE",
                retry_count=0,
            )
            db.add(state)
        elif payload.force and state.status == "FAILED":
            state.status = "IDLE"
        queued_count += 1

    db.commit()
    job_id = f"sync_{uuid4().hex[:12]}"
    log_event(
        logger,
        logging.INFO,
        "sync.trigger",
        f"手动触发同步任务 {job_id}",
        job_id=job_id,
        scope=payload.scope,
        force=payload.force,
        queued_count=queued_count,
        skipped_cooldown_count=skipped_cooldown_count,
    )
    return SyncTriggerResponse(
        job_id=job_id,
        queued_count=queued_count,
        skipped_cooldown_count=skipped_cooldown_count,
    )


def get_sync_status(db: Session) -> SyncStatusResponse:
    """汇总市场最新交易日水位、6 域名熔断状态、最近失败项与运行中任务。"""
    latest_trade_date = db.scalar(select(func.max(DailyQuote.trade_date)))
    breakers = [BreakerStateDTO.model_validate(s) for s in breaker_registry.get_all_states()]

    failed_rows = list(
        db.scalars(
            select(SyncState)
            .where(SyncState.status == "FAILED")
            .order_by(SyncState.last_attempt_at.desc())
            .limit(20)
        ).all()
    )
    running_rows = list(
        db.scalars(
            select(SyncState)
            .where(SyncState.status == "RUNNING")
            .order_by(SyncState.last_attempt_at.desc())
        ).all()
    )

    return SyncStatusResponse(
        market_latest_trade_date=latest_trade_date,
        breakers=breakers,
        recent_failures=[
            SyncFailureItemDTO(
                target_key=r.target_key,
                data_type=r.data_type,
                provider=r.provider,
                retry_count=r.retry_count,
                last_attempt_at=r.last_attempt_at,
                error_message=r.error_message,
            )
            for r in failed_rows
        ],
        running_jobs=[
            SyncRunningJobDTO(
                target_key=r.target_key,
                data_type=r.data_type,
                provider=r.provider,
                last_attempt_at=r.last_attempt_at,
            )
            for r in running_rows
        ],
    )


def reset_sync_breaker(domain: str) -> BreakerStateDTO:
    """手动复位指定外部源域名熔断器并记录运维操作日志。"""
    snap = breaker_registry.reset_domain(domain)
    log_event(
        logger,
        logging.INFO,
        "sync.breaker.reset",
        f"运维手动重置域名熔断器 {domain}",
        domain=domain,
    )
    return BreakerStateDTO.model_validate(snap)
