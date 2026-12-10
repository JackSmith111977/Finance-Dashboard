"""结构化 JSONL 日志、X-Trace-Id 链路追踪与统一错误响应测试。"""

import json
import logging
from pathlib import Path

from fastapi import APIRouter, FastAPI
from pytest import MonkeyPatch

from app.core.exceptions import NotFoundError
from app.core.logging import log_event, reset_trace_id, set_trace_id, setup_logging
from app.core.schemas import HealthResponse
from app.main import create_app
from app.modules.health import router as health_router
from tests.asgi_helper import asgi_request


def _build_test_app(monkeypatch: MonkeyPatch) -> FastAPI:
    monkeypatch.setattr(
        health_router,
        "check_database_health",
        lambda: ("ok", ["market", "workspace"]),
    )
    app = create_app()
    setup_logging(enable_file_handlers=False)
    probe = APIRouter(prefix="/api/v1/_probe")

    @probe.get("/ok", response_model=HealthResponse)
    async def trigger_ok() -> HealthResponse:
        return health_router.get_health()

    @probe.get("/not-found")
    async def trigger_not_found() -> None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            "未找到指定标的",
            detail={"asset_id": "CN_STOCK:999999"},
        )

    @probe.get("/items/{item_id}")
    async def trigger_validation(item_id: int) -> dict[str, int]:
        return {"item_id": item_id}

    @probe.get("/boom")
    async def trigger_unhandled() -> None:
        raise RuntimeError("postgresql://finance:super_secret_pw@localhost:5432/finance_dashboard")

    app.include_router(probe)
    return app


def test_trace_id_generated_and_echoed_on_health(monkeypatch: MonkeyPatch) -> None:
    """未携带请求头时自动生成 X-Trace-Id；携带时原样回传。"""
    app = _build_test_app(monkeypatch)

    resp_auto = asgi_request(app, "GET", "/api/v1/_probe/ok")
    assert resp_auto.status_code == 200
    assert resp_auto.json()["status"] == "ok"
    auto_id = resp_auto.headers.get("X-Trace-Id", "")
    assert auto_id.startswith("req_")
    assert len(auto_id) == 16

    resp_echo = asgi_request(
        app,
        "GET",
        "/api/v1/_probe/ok",
        headers={"X-Trace-Id": "req_customtrace01"},
    )
    assert resp_echo.status_code == 200
    assert resp_echo.headers.get("X-Trace-Id") == "req_customtrace01"


def test_unified_error_responses_preserve_trace_id_and_redact_500(
    monkeypatch: MonkeyPatch,
) -> None:
    """验证 AppError、422 校验失败与 500 未捕获异常均输出标准 ErrorResponse 且不泄露凭证。"""
    app = _build_test_app(monkeypatch)

    res_404 = asgi_request(
        app,
        "GET",
        "/api/v1/_probe/not-found",
        headers={"X-Trace-Id": "req_trace404abc"},
    )
    assert res_404.status_code == 404
    assert res_404.headers["X-Trace-Id"] == "req_trace404abc"
    assert res_404.json() == {
        "error_code": "ASSET_NOT_FOUND",
        "message": "未找到指定标的",
        "trace_id": "req_trace404abc",
        "detail": {"asset_id": "CN_STOCK:999999"},
    }

    res_422 = asgi_request(app, "GET", "/api/v1/_probe/items/not_an_int")
    assert res_422.status_code == 422
    body_422 = res_422.json()
    assert body_422["error_code"] == "VALIDATION_ERROR"
    assert body_422["trace_id"] == res_422.headers["X-Trace-Id"]
    assert isinstance(body_422["detail"]["errors"], list)

    res_500 = asgi_request(
        app,
        "GET",
        "/api/v1/_probe/boom",
        headers={"X-Trace-Id": "req_trace500xyz"},
    )
    assert res_500.status_code == 500
    assert res_500.headers["X-Trace-Id"] == "req_trace500xyz"
    body_500 = res_500.json()
    assert body_500["error_code"] == "INTERNAL_SERVER_ERROR"
    assert body_500["trace_id"] == "req_trace500xyz"
    assert "super_secret_pw" not in res_500.text


def test_jsonl_dual_stream_routing_and_redaction(tmp_path: Path) -> None:
    """验证 JSONL 信封格式、INFO/WARNING+ 双文件分流与敏感字段脱敏。"""
    setup_logging(log_level="INFO", log_dir=tmp_path, enable_file_handlers=True)
    test_logger = logging.getLogger("app.test_observability")
    token = set_trace_id("req_jsonl0001")
    try:
        log_event(
            test_logger,
            logging.INFO,
            "audit.write",
            "测试审计写操作",
            actor="web",
            database_url="postgresql://finance:real_secret@localhost:5432/fin",
            api_token="top-secret-token",
        )
        log_event(
            test_logger,
            logging.WARNING,
            "breaker.transition",
            "测试熔断开启",
            domain="em_push2",
            from_state="CLOSED",
            to_state="OPEN",
            password="hidden",
        )
    finally:
        reset_trace_id(token)
        # 测试结束关闭文件句柄，保证 Windows 下 tmp_path 正常释放
        setup_logging(enable_file_handlers=False)

    app_lines = [
        json.loads(line)
        for line in (tmp_path / "app.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    err_lines = [
        json.loads(line)
        for line in (tmp_path / "error.jsonl").read_text(encoding="utf-8").splitlines()
    ]

    assert len(app_lines) == 2
    assert len(err_lines) == 1

    first = app_lines[0]
    assert set(first.keys()) == {"ts", "level", "event", "trace_id", "logger", "msg", "fields"}
    assert first["trace_id"] == "req_jsonl0001"
    assert first["event"] == "audit.write"
    assert first["fields"]["database_url"] == "***"
    assert first["fields"]["api_token"] == "***"

    warn = err_lines[0]
    assert warn["level"] == "WARNING"
    assert warn["event"] == "breaker.transition"
    assert warn["fields"]["password"] == "***"
