"""APScheduler 盘后定时同步与启动漏拉补偿调度任务定义。"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.date import DateTrigger
from sqlalchemy import func, select

from app.core.database import SessionLocal
from app.core.logging import log_event
from app.modules.assets.models import Asset
from app.modules.sync.executor import sync_asset_list, sync_watched_pool
from app.plugins.providers import akshare_provider

logger = logging.getLogger("app.scheduler")

_scheduler: BackgroundScheduler | None = None


def run_daily_asset_list_job() -> None:
    """盘后全市场标的清单日刷任务（工作日 16:00）。"""
    try:
        with SessionLocal() as db:
            sync_asset_list(db, akshare_provider)
    except Exception as exc:  # noqa: BLE001
        log_event(
            logger,
            logging.ERROR,
            "scheduler.job.failed",
            f"盘后全市场目录同步失败: {exc}",
            job_id="daily_asset_list_sync",
        )


def _warmup_market_overview_safe() -> None:
    """开机及盘后异步预热全市场涨平跌与两市成交额快照，避免首页首屏等待或降级。"""
    try:
        akshare_provider.fetch_market_overview_snapshot(use_cache=False)
    except Exception as exc:  # noqa: BLE001
        log_event(
            logger,
            logging.WARNING,
            "scheduler.overview_warmup.failed",
            f"大盘市场广度预热未成功: {exc}",
        )


def run_daily_watched_pool_job() -> None:
    """盘后自选关注池与核心指数收盘同步任务（工作日 16:05）。"""
    _warmup_market_overview_safe()
    try:
        sync_watched_pool(SessionLocal, akshare_provider, force=False)
    except Exception as exc:  # noqa: BLE001
        log_event(
            logger,
            logging.ERROR,
            "scheduler.job.failed",
            f"盘后关注池同步失败: {exc}",
            job_id="daily_watched_pool_sync",
        )


def run_startup_catchup_job() -> None:
    """服务启动后异步冷启动/漏拉补偿任务（预热大盘广度 + 补齐目录 + 同步关注池）。"""
    _warmup_market_overview_safe()
    try:
        with SessionLocal() as db:
            asset_count = db.scalar(select(func.count()).select_from(Asset)) or 0
            if asset_count == 0:
                sync_asset_list(db, akshare_provider)
        sync_watched_pool(SessionLocal, akshare_provider, force=False)
    except Exception as exc:  # noqa: BLE001
        log_event(
            logger,
            logging.WARNING,
            "scheduler.startup_catchup.failed",
            f"开机补偿同步未完全成功: {exc}",
            job_id="startup_catchup_sync",
        )


def build_scheduler() -> BackgroundScheduler:
    """构建并注册 V1 盘后定时同步与启动漏拉补偿任务。"""
    scheduler = BackgroundScheduler(timezone="Asia/Shanghai")
    scheduler.add_job(
        run_daily_asset_list_job,
        trigger=CronTrigger(day_of_week="mon-fri", hour=16, minute=0, timezone="Asia/Shanghai"),
        id="daily_asset_list_sync",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.add_job(
        run_daily_watched_pool_job,
        trigger=CronTrigger(day_of_week="mon-fri", hour=16, minute=5, timezone="Asia/Shanghai"),
        id="daily_watched_pool_sync",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.add_job(
        run_daily_watched_pool_job,
        trigger=CronTrigger(day_of_week="mon-fri", hour=16, minute=45, timezone="Asia/Shanghai"),
        id="daily_watched_pool_catchup",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.add_job(
        run_startup_catchup_job,
        trigger=DateTrigger(run_date=datetime.now(UTC) + timedelta(seconds=5)),
        id="startup_catchup_sync",
        replace_existing=True,
    )
    return scheduler


def start_scheduler() -> BackgroundScheduler:
    """幂等启动全局后台调度器实例。"""
    global _scheduler
    if _scheduler is None:
        _scheduler = build_scheduler()
    if not _scheduler.running:
        _scheduler.start()
        log_event(
            logger,
            logging.INFO,
            "scheduler.started",
            "APScheduler 盘后调度器已启动",
            jobs=[j.id for j in _scheduler.get_jobs()],
        )
    return _scheduler


def shutdown_scheduler() -> None:
    """在应用关闭阶段优雅停止调度器。"""
    global _scheduler
    if _scheduler is not None and _scheduler.running:
        _scheduler.shutdown(wait=False)
        log_event(logger, logging.INFO, "scheduler.stopped", "APScheduler 盘后调度器已停止")


def get_scheduler_jobs() -> list[dict[str, str | None]]:
    """返回当前注册调度任务快照（供测试与状态观测）。"""
    if _scheduler is None:
        return []
    return [
        {
            "id": str(job.id),
            "next_run_time": job.next_run_time.isoformat() if job.next_run_time else None,
        }
        for job in _scheduler.get_jobs()
    ]
