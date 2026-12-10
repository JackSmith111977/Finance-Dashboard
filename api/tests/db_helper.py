"""零网络 SQLite 内存测试数据库工厂（仅在测试元拷贝上适配 PG 方言特性）。"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy import MetaData, create_engine, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session, sessionmaker

import app.modules.assets  # noqa: F401
import app.modules.market  # noqa: F401
import app.modules.watchlist  # noqa: F401
from app.core.database import Base, get_db
from app.main import create_app


def create_sqlite_test_session() -> Session:
    """创建零网络 SQLite 内存数据库并初始化 7 张业务表。"""
    engine = create_engine(
        "sqlite:///:memory:",
        future=True,
        execution_options={"schema_translate_map": {"market": None, "workspace": None}},
    )

    test_metadata = MetaData()
    for orig_table in Base.metadata.sorted_tables:
        cloned = orig_table.to_metadata(test_metadata)
        cloned.schema = None
        for col in cloned.columns:
            if isinstance(col.type, JSONB):
                col.type = sa.JSON()
            if col.primary_key and isinstance(col.type, sa.BigInteger):
                col.type = sa.Integer()
            if col.server_default is not None:
                default_arg = str(getattr(col.server_default, "arg", ""))
                if "::jsonb" in default_arg:
                    col.server_default = sa.DefaultClause(text(default_arg.replace("::jsonb", "")))
        # 移除 PostgreSQL 专有索引参数（GIN、条件唯一部分索引），避免 SQLite 建表冲突
        for idx in list(cloned.indexes):
            if any(k.startswith("postgresql_") for k in idx.dialect_kwargs):
                cloned.indexes.discard(idx)

    test_metadata.create_all(engine)
    session_factory = sessionmaker(
        bind=engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
    )
    return session_factory()


def build_test_app_with_db(db: Session):
    """构建覆盖 get_db 依赖为内存测试会话的 FastAPI 应用。"""
    app = create_app()

    async def _override_get_db() -> Session:
        return db

    app.dependency_overrides[get_db] = _override_get_db
    return app
