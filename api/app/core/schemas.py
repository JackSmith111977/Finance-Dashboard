"""核心通用 Pydantic 响应模型。"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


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
