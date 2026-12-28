"""手动同步触发、水位状态与熔断运维 REST 契约模型。"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class SyncTriggerRequest(BaseModel):
    """手动触发异步同步任务请求载荷。"""

    scope: Literal["ASSET", "WATCHLIST", "WATCHED_POOL", "ASSET_LIST"]
    target_id: str | None = None
    force: bool = False
    full_refresh: bool = Field(
        default=False,
        description="是否从历史起点全量重刷（原地覆写校准复权因子与历史股息率，不删旧行）",
    )


class SyncTriggerResponse(BaseModel):
    """同步任务入队响应结构（202 Accepted）。"""

    job_id: str
    queued_count: int
    skipped_cooldown_count: int


class BreakerStateDTO(BaseModel):
    """单域名熔断器当前运行状态。"""

    domain: str
    state: Literal["CLOSED", "OPEN", "HALF_OPEN"]
    consecutive_failures: int
    cooldown_remaining_sec: int


class SyncFailureItemDTO(BaseModel):
    """最近一次同步失败的任务状态摘要。"""

    target_key: str
    asset_name: str | None = None
    data_type: str
    provider: str
    retry_count: int
    last_attempt_at: datetime | None = None
    cooldown_remaining_sec: int = 0
    error_message: str | None = None


class SyncRunningJobDTO(BaseModel):
    """运行中或排队等待中的同步任务状态条目。"""

    target_key: str
    asset_name: str | None = None
    data_type: str
    provider: str
    status: Literal["RUNNING", "IDLE"] = "RUNNING"
    elapsed_sec: int = 0
    last_attempt_at: datetime | None = None


class SyncCompletedItemDTO(BaseModel):
    """最近同步成功的任务记录。"""

    target_key: str
    asset_name: str | None = None
    data_type: str
    provider: str
    watermark_date: date | None = None
    last_success_at: datetime | None = None


class ScheduledJobDTO(BaseModel):
    """后台定时调度任务下一次触发时间摘要。"""

    id: str
    next_run_time: str | None = None


class SyncStatusResponse(BaseModel):
    """数据同步总览与熔断状态面板响应。"""

    market_latest_trade_date: date | None = None
    breakers: list[BreakerStateDTO] = Field(default_factory=list)
    recent_failures: list[SyncFailureItemDTO] = Field(default_factory=list)
    running_jobs: list[SyncRunningJobDTO] = Field(default_factory=list)
    recent_completed: list[SyncCompletedItemDTO] = Field(default_factory=list)
    scheduled_jobs: list[ScheduledJobDTO] = Field(default_factory=list)


class LogEntryDTO(BaseModel):
    """单条结构化 JSONL 日志记录（已脱敏）。"""

    ts: str
    level: str
    event: str
    trace_id: str
    logger: str
    msg: str
    fields: dict[str, Any] = Field(default_factory=dict)


class SyncLogsResponse(BaseModel):
    """结构化运维日志检索响应。"""

    stream: Literal["app", "error"]
    items: list[LogEntryDTO] = Field(default_factory=list)
    total_scanned: int = 0
    truncated: bool = False
