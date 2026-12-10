"""PostgreSQL 数据库连接、ORM 基类与健康检查模块。"""

from collections.abc import Generator
from typing import Annotated, Literal

from fastapi import Depends
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

EXPECTED_SCHEMAS: tuple[str, str] = ("market", "workspace")


class Base(DeclarativeBase):
    """SQLAlchemy 2.0 ORM 声明式基类。"""


engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    connect_args={"connect_timeout": 3},
    future=True,
)

SessionLocal = sessionmaker(
    bind=engine,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    """生成 FastAPI 请求级数据库会话，请求结束后自动关闭。"""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


DbSession = Annotated[Session, Depends(get_db)]


def check_database_health() -> tuple[Literal["ok", "unreachable"], list[str]]:
    """探测 PostgreSQL 连通性与双 Schema 初始化状态。

    Returns:
        二元组 `(database_status, schemas)`：
        - 当数据库可连通时，返回 `("ok", 已存在的业务 schema 列表)`；
        - 当数据库不可达或查询异常时，安全捕获异常并返回 `("unreachable", [])`。
    """
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            rows = conn.execute(
                text(
                    "SELECT schema_name FROM information_schema.schemata "
                    "WHERE schema_name IN ('market', 'workspace') "
                    "ORDER BY schema_name"
                )
            ).scalars()
            schemas = list(rows)
        return "ok", schemas
    except SQLAlchemyError:
        return "unreachable", []
