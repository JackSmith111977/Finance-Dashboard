"""FastAPI 应用主入口与生命周期管理。"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.core.config import settings
from app.modules.health.router import router as health_router


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """应用启动与关闭生命周期钩子。

    TODO(slice-1): 挂载 APScheduler 盘后定时同步与开机漏拉补偿任务。
    TODO(slice-3): 按配置挂载 FastMCP 服务端点。
    """
    yield


def create_app() -> FastAPI:
    """构建并配置 FastAPI 应用实例。"""
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )
    application.include_router(health_router, prefix="/api/v1")
    return application


app = create_app()
