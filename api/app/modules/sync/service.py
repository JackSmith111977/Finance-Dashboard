"""数据同步调度水位检查、L2 退避控制与熔断状态汇总逻辑。"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.exceptions import NotFoundError, ValidationAppError
from app.core.logging import log_event
from app.core.resilience import breaker_registry, compute_l2_backoff_seconds
from app.modules.assets.models import Asset, SyncState
from app.modules.market.helpers import DEFAULT_USER_ID
from app.modules.market.models import DailyQuote
from app.modules.sync.executor import (
    collect_watched_pool_asset_ids,
    get_l2_cooldown_remaining_sec,
    singleflight,
    sync_asset_list,
    sync_watched_pool,
)
from app.modules.sync.schemas import (
    BreakerStateDTO,
    LogEntryDTO,
    ScheduledJobDTO,
    SyncCompletedItemDTO,
    SyncFailureItemDTO,
    SyncLogsResponse,
    SyncRunningJobDTO,
    SyncStatusResponse,
    SyncTriggerRequest,
    SyncTriggerResponse,
)
from app.modules.watchlist.models import Watchlist, WatchlistItem
from app.plugins.providers import akshare_provider
from app.scheduler import get_scheduler_jobs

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
        if payload.full_refresh:
            # 按需全量重刷时覆盖自选池 + 核心指数 + 已落库 ETF，一次性原地校准全部历史复权与股息率
            pool_ids = set(collect_watched_pool_asset_ids(db, user_id=user_id))
            cached_etf_ids = set(
                db.scalars(
                    select(DailyQuote.asset_id)
                    .join(Asset, Asset.asset_id == DailyQuote.asset_id)
                    .where(Asset.asset_type == "ETF")
                    .distinct()
                ).all()
            )
            return [(aid, "DAILY_QUOTE") for aid in sorted(pool_ids | cached_etf_ids)]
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
    queued_targets: list[tuple[str, str]] = []
    skipped_cooldown_count = 0

    effective_force = payload.force or payload.full_refresh
    for target_key, data_type in targets:
        state = db.get(SyncState, (target_key, data_type))
        if (
            not effective_force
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
        elif effective_force and state.status == "FAILED":
            state.status = "IDLE"
        queued_targets.append((target_key, data_type))

    db.commit()
    queued_count = len(queued_targets)
    job_id = f"sync_{uuid4().hex[:12]}"

    if settings.enable_live_sync and queued_targets:
        if payload.scope == "ASSET_LIST":

            def _bg_asset_list() -> None:
                with SessionLocal() as bg_db:
                    sync_asset_list(bg_db, akshare_provider)

            singleflight.submit_dedup(("CN_ALL", "ASSET_LIST"), _bg_asset_list)
        else:
            asset_ids_to_sync = [t[0] for t in queued_targets]
            singleflight.submit_dedup(
                (
                    f"{payload.scope}:FULL" if payload.full_refresh else payload.scope,
                    payload.target_id or "POOL",
                ),
                lambda: sync_watched_pool(
                    SessionLocal,
                    akshare_provider,
                    asset_ids=asset_ids_to_sync,
                    force=effective_force,
                    full_refresh=payload.full_refresh,
                ),
            )

    log_event(
        logger,
        logging.INFO,
        "sync.trigger",
        f"手动触发同步任务 {job_id}",
        job_id=job_id,
        scope=payload.scope,
        force=effective_force,
        full_refresh=payload.full_refresh,
        queued_count=queued_count,
        skipped_cooldown_count=skipped_cooldown_count,
    )
    return SyncTriggerResponse(
        job_id=job_id,
        queued_count=queued_count,
        skipped_cooldown_count=skipped_cooldown_count,
    )


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


def get_sync_status(db: Session) -> SyncStatusResponse:
    """汇总市场最新交易日水位、6 域名熔断状态、进行中/排队、失败冷却及最近完成任务。"""
    now = datetime.now(UTC)
    latest_trade_date = db.scalar(select(func.max(DailyQuote.trade_date)))
    breakers = [BreakerStateDTO.model_validate(s) for s in breaker_registry.get_all_states()]

    failed_rows = list(
        db.scalars(
            select(SyncState)
            .where(SyncState.status == "FAILED")
            .order_by(SyncState.last_attempt_at.desc())
            .limit(30)
        ).all()
    )
    active_rows = list(
        db.scalars(
            select(SyncState)
            .where(SyncState.status.in_(("RUNNING", "IDLE")))
            .order_by(SyncState.last_attempt_at.desc())
            .limit(50)
        ).all()
    )
    active_rows.sort(key=lambda r: 0 if r.status == "RUNNING" else 1)

    completed_rows = list(
        db.scalars(
            select(SyncState)
            .where(SyncState.status == "SUCCESS")
            .order_by(SyncState.last_success_at.desc())
            .limit(15)
        ).all()
    )

    target_keys = {
        r.target_key
        for r in (*failed_rows, *active_rows, *completed_rows)
        if r.target_key != "CN_ALL"
    }
    name_map: dict[str, str] = {"CN_ALL": "全市场标的清单"}
    if target_keys:
        for aid, name in db.execute(
            select(Asset.asset_id, Asset.name).where(Asset.asset_id.in_(target_keys))
        ).all():
            name_map[aid] = name

    running_jobs: list[SyncRunningJobDTO] = []
    for row in active_rows:
        attempt_utc = _ensure_utc(row.last_attempt_at)
        elapsed_sec = (
            max(0, int((now - attempt_utc).total_seconds()))
            if row.status == "RUNNING" and attempt_utc is not None
            else 0
        )
        running_jobs.append(
            SyncRunningJobDTO(
                target_key=row.target_key,
                asset_name=name_map.get(row.target_key),
                data_type=row.data_type,
                provider=row.provider,
                status="RUNNING" if row.status == "RUNNING" else "IDLE",
                elapsed_sec=elapsed_sec,
                last_attempt_at=row.last_attempt_at,
            )
        )

    recent_failures = [
        SyncFailureItemDTO(
            target_key=r.target_key,
            asset_name=name_map.get(r.target_key),
            data_type=r.data_type,
            provider=r.provider,
            retry_count=r.retry_count,
            last_attempt_at=r.last_attempt_at,
            cooldown_remaining_sec=get_l2_cooldown_remaining_sec(r, now),
            error_message=r.error_message,
        )
        for r in failed_rows
    ]

    recent_completed = [
        SyncCompletedItemDTO(
            target_key=r.target_key,
            asset_name=name_map.get(r.target_key),
            data_type=r.data_type,
            provider=r.provider,
            watermark_date=r.watermark_date,
            last_success_at=r.last_success_at,
        )
        for r in completed_rows
    ]

    scheduled_jobs = [ScheduledJobDTO.model_validate(j) for j in get_scheduler_jobs()]

    return SyncStatusResponse(
        market_latest_trade_date=latest_trade_date,
        breakers=breakers,
        recent_failures=recent_failures,
        running_jobs=running_jobs,
        recent_completed=recent_completed,
        scheduled_jobs=scheduled_jobs,
    )


_MAX_LOG_TAIL_BYTES = 524_288


def get_sync_logs(
    *,
    stream: Literal["app", "error"] = "app",
    level: Literal["ALL", "INFO", "WARNING", "ERROR"] = "ALL",
    category: Literal["ALL", "sync", "provider", "breaker", "http", "scheduler"] = "ALL",
    exclude_routine_http: bool = True,
    q: str | None = None,
    limit: int = 100,
    log_dir: Path | None = None,
) -> SyncLogsResponse:
    """倒序读取已脱敏的 JSONL 结构化日志并按级别、事件模块与关键字筛选。"""
    resolved_dir = log_dir or settings.log_dir
    file_path = resolved_dir / ("error.jsonl" if stream == "error" else "app.jsonl")
    if not file_path.exists():
        return SyncLogsResponse(stream=stream, items=[], total_scanned=0, truncated=False)

    file_size = file_path.stat().st_size
    seek_truncated = file_size > _MAX_LOG_TAIL_BYTES
    with file_path.open("rb") as fp:
        if seek_truncated:
            fp.seek(file_size - _MAX_LOG_TAIL_BYTES)
        raw_bytes = fp.read()

    lines = raw_bytes.decode("utf-8", errors="ignore").splitlines()
    if seek_truncated and lines:
        # 丢弃可能从多字节或半行中间截断的首行，确保每行都是完整 JSON
        lines = lines[1:]

    q_lower = q.strip().lower() if q and q.strip() else None
    clamped_limit = max(1, min(limit, 300))
    matched: list[LogEntryDTO] = []
    total_scanned = 0
    truncated = False

    for line in reversed(lines):
        stripped = line.strip()
        if not stripped:
            continue
        try:
            raw_obj = json.loads(stripped)
        except json.JSONDecodeError:
            continue
        if not isinstance(raw_obj, dict):
            continue

        total_scanned += 1
        entry_level = str(raw_obj.get("level") or "INFO").upper()
        event = str(raw_obj.get("event") or "app.log")
        trace_id = str(raw_obj.get("trace_id") or "-")
        logger_name = str(raw_obj.get("logger") or "app")
        msg = str(raw_obj.get("msg") or "")
        raw_fields = raw_obj.get("fields")
        fields = raw_fields if isinstance(raw_fields, dict) else {}

        if level != "ALL" and entry_level != level:
            continue
        if exclude_routine_http and event == "http.request":
            continue
        if category != "ALL" and not event.startswith(f"{category}."):
            continue
        if q_lower:
            haystack = " ".join(
                (
                    event,
                    msg,
                    trace_id,
                    logger_name,
                    json.dumps(fields, ensure_ascii=False, default=str),
                )
            ).lower()
            if q_lower not in haystack:
                continue

        matched.append(
            LogEntryDTO(
                ts=str(raw_obj.get("ts") or ""),
                level=entry_level,
                event=event,
                trace_id=trace_id,
                logger=logger_name,
                msg=msg,
                fields=fields,
            )
        )
        if len(matched) >= clamped_limit:
            truncated = True
            break

    return SyncLogsResponse(
        stream=stream,
        items=matched,
        total_scanned=total_scanned,
        truncated=truncated,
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
