"""手动同步触发、水位状态与熔断运维 REST 契约模型。"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class SyncTriggerRequest(BaseModel):
    """手动触发异步同步任务请求载荷。"""

    scope: Literal["ASSET", "WATCHLIST", "WATCHED_POOL", "ASSET_LIST"]
    target_id: str | None = None
    force: bool = False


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
    data_type: str
    provider: str
    retry_count: int
    last_attempt_at: datetime | None = None
    error_message: str | None = None


class SyncRunningJobDTO(BaseModel):
    """运行中同步任务状态条目。"""

    target_key: str
    data_type: str
    provider: str
    last_attempt_at: datetime | None = None


class SyncStatusResponse(BaseModel):
    """数据同步总览与熔断状态面板响应。"""

    market_latest_trade_date: date | None = None
    breakers: list[BreakerStateDTO] = Field(default_factory=list)
    recent_failures: list[SyncFailureItemDTO] = Field(default_factory=list)
    running_jobs: list[SyncRunningJobDTO] = Field(default_factory=list)
