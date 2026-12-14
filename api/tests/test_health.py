"""健康检查模块与接口路由离线单元测试。"""

from pytest import MonkeyPatch

from app.core.config import settings
from app.main import app
from app.modules.health import router as health_router


def test_health_route_registered_with_expected_contract() -> None:
    """确认 /api/v1/health GET 路由与 HealthResponse OpenAPI 契约已正确注册。"""
    openapi_schema = app.openapi()

    assert "/api/v1/health" in openapi_schema["paths"]
    assert "get" in openapi_schema["paths"]["/api/v1/health"]

    health_schema = openapi_schema["components"]["schemas"]["HealthResponse"]
    properties = health_schema["properties"]
    assert {"status", "version", "database", "schemas", "timestamp"} <= set(properties.keys())


def test_health_ok_when_database_and_schemas_ready(monkeypatch: MonkeyPatch) -> None:
    """数据库可达且 market/workspace 均已初始化时，应返回 ok 状态。"""
    monkeypatch.setattr(
        health_router,
        "check_database_health",
        lambda: ("ok", ["market", "workspace"]),
    )

    result = health_router.get_health()
    payload = result.model_dump(mode="json")

    assert payload["status"] == "ok"
    assert payload["version"] == settings.app_version
    assert payload["database"] == "ok"
    assert payload["schemas"] == ["market", "workspace"]
    assert "timestamp" in payload


def test_health_degraded_when_database_unreachable(monkeypatch: MonkeyPatch) -> None:
    """数据库不可达时，健康检查应返回 degraded 降级状态而非抛出异常。"""
    monkeypatch.setattr(
        health_router,
        "check_database_health",
        lambda: ("unreachable", []),
    )

    result = health_router.get_health()
    payload = result.model_dump(mode="json")

    assert payload["status"] == "degraded"
    assert payload["version"] == settings.app_version
    assert payload["database"] == "unreachable"
    assert payload["schemas"] == []


def test_health_degraded_when_schema_missing(monkeypatch: MonkeyPatch) -> None:
    """数据库可达但缺少核心 Schema 时，应标记为 degraded 提醒尚未执行迁移。"""
    monkeypatch.setattr(
        health_router,
        "check_database_health",
        lambda: ("ok", ["market"]),
    )

    result = health_router.get_health()
    payload = result.model_dump(mode="json")

    assert payload["status"] == "degraded"
    assert payload["database"] == "ok"
    assert payload["schemas"] == ["market"]
