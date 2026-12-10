"""核心通用 Pydantic 响应模型。"""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, PlainSerializer, WithJsonSchema

DecimalStr = Annotated[
    Decimal,
    PlainSerializer(lambda v: str(v), return_type=str, when_used="json"),
    WithJsonSchema({"type": "string", "format": "decimal"}, mode="serialization"),
]


class HealthResponse(BaseModel):
    """系统健康检查响应模型。"""

    status: Literal["ok", "degraded"] = Field(
        ...,
        description="整体服务健康状态：数据库可达且双 Schema 就绪为 ok，否则为 degraded",
    )
    version: str = Field(..., description="后端应用当前语义化版本号")
    database: Literal["ok", "unreachable"] = Field(
        ...,
        description="PostgreSQL 数据库连接状态",
    )
    schemas: list[str] = Field(
        default_factory=list,
        description="数据库中已初始化的核心业务 Schema 列表（期望包含 market 与 workspace）",
    )
    timestamp: datetime = Field(..., description="健康检查响应生成时间（UTC）")


class ErrorResponse(BaseModel):
    """全局统一错误响应模型（所有 4xx / 5xx 接口共用）。"""

    error_code: str = Field(..., description="机器可读稳定错误码，如 ASSET_NOT_FOUND")
    message: str = Field(..., description="面向前端展示的中文错误摘要")
    trace_id: str = Field(..., description="请求链路追踪 ID，与响应头 X-Trace-Id 一致")
    detail: dict[str, Any] | list[Any] | None = Field(
        default=None,
        description="可选结构化错误上下文详情（不含敏感凭证与内部堆栈）",
    )


class FreshnessMeta(BaseModel):
    """行情与聚合查询响应统一数据新鲜度元信息。"""

    source_mode: Literal["EOD", "INTRADAY_CACHE", "STALE_FALLBACK"] = Field(
        ...,
        description=(
            "数据来源口径：EOD 收盘落库 / INTRADAY_CACHE 盘中缓存 / STALE_FALLBACK 降级旧值"
        ),
    )
    as_of: date | None = Field(default=None, description="数据对应最新交易日（零数据时可空）")
    as_of_time: datetime | None = Field(
        default=None,
        description="盘中快照或分时最新采样时间（UTC）",
    )
    is_stale: bool = Field(default=False, description="是否因上游失败或熔断触发了旧数据降级")
    sync_status: Literal["READY", "SYNCING", "DEFERRED"] = Field(
        default="READY",
        description="同步状态：READY 就绪 / SYNCING 后台同步中 / DEFERRED 全通道熔断延迟",
    )
    retry_after_sec: int | None = Field(
        default=None,
        description="当 sync_status 为 SYNCING 或 DEFERRED 时建议前端下次轮询秒数",
    )
