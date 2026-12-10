"""全局业务异常体系与统一 ErrorResponse 异常处理器。"""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.logging import generate_trace_id, get_trace_id, log_event
from app.core.schemas import ErrorResponse

logger = logging.getLogger("app.exceptions")


class AppError(Exception):
    """领域层基础业务异常，映射为标准 REST ErrorResponse。"""

    def __init__(
        self,
        error_code: str,
        message: str,
        *,
        status_code: int = 400,
        detail: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.error_code = error_code
        self.message = message
        self.status_code = status_code
        self.detail = detail


class NotFoundError(AppError):
    """资源不存在异常（HTTP 404）。"""

    def __init__(
        self,
        error_code: str,
        message: str,
        *,
        detail: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__(error_code, message, status_code=404, detail=detail)


class ConflictError(AppError):
    """资源冲突异常（HTTP 409）。"""

    def __init__(
        self,
        error_code: str,
        message: str,
        *,
        detail: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__(error_code, message, status_code=409, detail=detail)


class ValidationAppError(AppError):
    """业务口径或参数语义校验失败异常（HTTP 422）。"""

    def __init__(
        self,
        error_code: str,
        message: str,
        *,
        detail: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__(error_code, message, status_code=422, detail=detail)


def _resolve_request_trace_id(request: Request) -> str:
    state_trace_id = getattr(request.state, "trace_id", None)
    if isinstance(state_trace_id, str) and state_trace_id:
        return state_trace_id
    ctx_trace_id = get_trace_id()
    if ctx_trace_id and ctx_trace_id != "-":
        return ctx_trace_id
    return generate_trace_id()


def _build_error_json_response(
    *,
    request: Request,
    status_code: int,
    error_code: str,
    message: str,
    detail: dict[str, Any] | list[Any] | None = None,
) -> JSONResponse:
    trace_id = _resolve_request_trace_id(request)
    body = ErrorResponse(
        error_code=error_code,
        message=message,
        trace_id=trace_id,
        detail=detail,
    ).model_dump(mode="json")
    return JSONResponse(
        status_code=status_code,
        content=body,
        headers={"X-Trace-Id": trace_id},
    )


def register_exception_handlers(app: FastAPI) -> None:
    """向 FastAPI 实例注册全局统一异常处理器。"""

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return _build_error_json_response(
            request=request,
            status_code=exc.status_code,
            error_code=exc.error_code,
            message=exc.message,
            detail=exc.detail,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        sanitized_errors = [
            {
                "loc": list(err.get("loc", ())),
                "msg": str(err.get("msg", "")),
                "type": str(err.get("type", "")),
            }
            for err in exc.errors()
        ]
        return _build_error_json_response(
            request=request,
            status_code=422,
            error_code="VALIDATION_ERROR",
            message="请求参数校验失败",
            detail={"errors": sanitized_errors},
        )

    @app.exception_handler(Exception)
    async def handle_unhandled_error(request: Request, exc: Exception) -> JSONResponse:
        trace_id = _resolve_request_trace_id(request)
        logger.error(
            "未捕获服务端异常: %s",
            type(exc).__name__,
            extra={
                "event": "http.unhandled_error",
                "trace_id": trace_id,
                "fields": {
                    "method": request.method,
                    "path": request.url.path,
                    "exc_type": type(exc).__name__,
                },
            },
        )
        log_event(
            logger,
            logging.DEBUG,
            "http.unhandled_error.detail",
            "未捕获异常内部上下文（仅 DEBUG 启用）",
            path=request.url.path,
            exc_type=type(exc).__name__,
        )
        return _build_error_json_response(
            request=request,
            status_code=500,
            error_code="INTERNAL_SERVER_ERROR",
            message="服务器内部异常，请凭 trace_id 排查日志",
            detail=None,
        )
