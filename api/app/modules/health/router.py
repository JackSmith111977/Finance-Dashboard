"""健康检查 API 路由。"""

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter

from app.core.config import settings
from app.core.database import EXPECTED_SCHEMAS, check_database_health
from app.core.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="查询后端服务、PostgreSQL 连通性与双 Schema 初始化状态",
)
def get_health() -> HealthResponse:
    """返回服务健康检查结果，用于前端探活与运维观测。"""
    db_status, schemas = check_database_health()
    has_all_schemas = all(schema in schemas for schema in EXPECTED_SCHEMAS)
    overall_status: Literal["ok", "degraded"] = (
        "ok" if db_status == "ok" and has_all_schemas else "degraded"
    )
    return HealthResponse(
        status=overall_status,
        version=settings.app_version,
        database=db_status,
        schemas=schemas,
        timestamp=datetime.now(UTC),
    )
