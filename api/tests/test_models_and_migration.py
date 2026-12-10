"""7 张核心表 ORM 元数据、PostgreSQL DDL 精度与 Alembic 离线迁移测试。"""

from pathlib import Path

from alembic import command
from alembic.config import Config
from pytest import CaptureFixture
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable

import app.modules.assets  # noqa: F401
import app.modules.market  # noqa: F401
import app.modules.watchlist  # noqa: F401
from app.core.database import Base

EXPECTED_TABLES = {
    "market.assets",
    "market.daily_quotes",
    "market.sync_states",
    "workspace.watchlists",
    "workspace.watchlist_items",
    "workspace.user_asset_meta",
    "workspace.trade_records",
}


def test_metadata_registers_all_seven_core_tables() -> None:
    """确认 Base.metadata 完整注册了自选观测模块的 7 张双 Schema 核心表。"""
    assert EXPECTED_TABLES <= set(Base.metadata.tables.keys())


def test_postgresql_ddl_precision_constraints_and_indexes() -> None:
    """验证 PostgreSQL 方言下禁用 FLOAT、NUMERIC 精度、JSONB 与核心索引/外键约束准确。"""
    dialect = postgresql.dialect()
    ddl_parts: list[str] = []
    for table_name in sorted(EXPECTED_TABLES):
        table = Base.metadata.tables[table_name]
        ddl_parts.append(str(CreateTable(table).compile(dialect=dialect)))
        for idx in table.indexes:
            ddl_parts.append(str(CreateIndex(idx).compile(dialect=dialect)))

    full_ddl = "\n".join(ddl_parts)
    upper_ddl = full_ddl.upper()

    # 精度红线：全库金额/价格/比率禁用 FLOAT / DOUBLE PRECISION
    assert "FLOAT" not in upper_ddl
    assert "DOUBLE PRECISION" not in upper_ddl

    assert "NUMERIC(20, 8)" in upper_ddl  # adj_factor 8 位小数防漂移
    assert "NUMERIC(20, 4)" in upper_ddl
    assert "NUMERIC(24, 4)" in upper_ddl
    assert "NUMERIC(10, 6)" in upper_ddl

    # JSONB 彩色标签与 GIN 索引、部分唯一索引、倒序索引
    assert "USING gin (tags jsonb_path_ops)" in full_ddl
    assert "WHERE is_default = true" in full_ddl
    assert "trade_date DESC" in full_ddl

    # 外键删除策略：行情级联，主观分组/元信息/买卖记录阻断
    assert "ON DELETE CASCADE" in upper_ddl
    assert "ON DELETE RESTRICT" in upper_ddl


def test_alembic_offline_upgrade_sql_generates_all_tables_and_seed(
    capsys: CaptureFixture[str],
) -> None:
    """验证 Alembic 离线从零升至 head 可无错生成 7 张表与默认自选分组初始化 SQL。"""
    api_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(api_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(api_dir / "alembic"))

    command.upgrade(cfg, "head", sql=True)
    sql_output = capsys.readouterr().out

    assert "CREATE SCHEMA IF NOT EXISTS market;" in sql_output
    assert "CREATE SCHEMA IF NOT EXISTS workspace;" in sql_output
    for table_name in EXPECTED_TABLES:
        assert f"CREATE TABLE {table_name}" in sql_output
    assert "INSERT INTO workspace.watchlists" in sql_output
    assert "默认自选" in sql_output
