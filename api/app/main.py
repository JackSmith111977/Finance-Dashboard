"""FastAPI 应用主入口与生命周期管理。"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import log_event, setup_logging
from app.core.middleware import TraceIdAndLoggingMiddleware
from app.modules.health.router import router as health_router

logger = logging.getLogger("app.lifecycle")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """应用启动与关闭生命周期钩子。

    TODO(slice-1): 挂载 APScheduler 盘后定时同步与开机漏拉补偿任务。
    TODO(slice-3): 按配置挂载 FastMCP 服务端点。
    """
    setup_logging()
    log_event(
        logger,
        logging.INFO,
        "app.startup",
        "Finance Dashboard API 启动完成",
        version=settings.app_version,
        env=settings.env,
    )
    try:
        yield
    finally:
        log_event(logger, logging.INFO, "app.shutdown", "Finance Dashboard API 正在关闭")


def create_app() -> FastAPI:
    """构建并配置 FastAPI 应用实例。"""
    setup_logging()
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )
    application.add_middleware(TraceIdAndLoggingMiddleware)
    register_exception_handlers(application)
    application.include_router(health_router, prefix="/api/v1")
    return application


app = create_app()
