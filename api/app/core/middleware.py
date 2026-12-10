"""请求级链路追踪与 HTTP 访问汇总日志中间件。"""

import logging
import time
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import settings
from app.core.logging import generate_trace_id, log_event, reset_trace_id, set_trace_id

logger = logging.getLogger("app.http")


def _extract_header(headers: list[tuple[bytes, bytes]], name: bytes) -> str | None:
    target = name.lower()
    for key, val in headers:
        if key.lower() == target:
            decoded = val.decode("latin-1").strip()
            if decoded:
                return decoded[:64]
    return None


class TraceIdAndLoggingMiddleware:
    """纯 ASGI 中间件：绑定 X-Trace-Id 并记录 HTTP 请求汇总事件。"""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """为每个 HTTP 请求生成或透传 trace_id，注入响应头并按耗时与状态码分级打点。"""
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        incoming_headers: list[tuple[bytes, bytes]] = list(scope.get("headers") or [])
        trace_id = _extract_header(incoming_headers, b"x-trace-id") or generate_trace_id()
        state: dict[str, Any] = scope.setdefault("state", {})
        state["trace_id"] = trace_id

        token = set_trace_id(trace_id)
        start = time.perf_counter()
        status_code = 500
        method = str(scope.get("method", "GET"))
        path = str(scope.get("path", ""))

        async def send_wrapper(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
                raw_headers = list(message.get("headers") or [])
                filtered = [(k, v) for k, v in raw_headers if k.lower() != b"x-trace-id"]
                filtered.append((b"x-trace-id", trace_id.encode("latin-1")))
                message = {**message, "headers": filtered}
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
            is_health = path.endswith("/health")
            is_slow = elapsed_ms > settings.slow_request_threshold_ms

            if status_code >= 500:
                level = logging.ERROR
                event = "http.request"
            elif is_slow:
                level = logging.WARNING
                event = "http.slow_request"
            elif is_health and status_code < 400:
                level = logging.DEBUG
                event = "http.request"
            else:
                level = logging.INFO
                event = "http.request"

            log_event(
                logger,
                level,
                event,
                f"{method} {path} -> {status_code} ({elapsed_ms}ms)",
                method=method,
                path=path,
                status_code=status_code,
                elapsed_ms=elapsed_ms,
            )
            reset_trace_id(token)
