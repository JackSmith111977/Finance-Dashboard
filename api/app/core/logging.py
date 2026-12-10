"""结构化日志与链路追踪基建。

基于 Python 标准库 logging + contextvars 输出双格式日志：
- stdout：简洁单行日志，便于本地开发排错
- api/logs/app.jsonl（INFO+，按天轮转 14 天）与 api/logs/error.jsonl（WARNING+，按天轮转 30 天）
"""

import json
import logging
import re
import sys
from contextvars import ContextVar, Token
from datetime import UTC, datetime
from logging.handlers import TimedRotatingFileHandler
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.core.config import settings

trace_id_var: ContextVar[str] = ContextVar("trace_id", default="-")
_MANAGED_HANDLERS: set[logging.Handler] = set()

_SENSITIVE_KEY_FRAGMENTS: tuple[str, ...] = (
    "password",
    "passwd",
    "secret",
    "token",
    "database_url",
    "authorization",
    "api_key",
)
_DSN_CREDENTIAL_PATTERN = re.compile(r"://([^:/\s]+):([^@/\s]+)@")


def generate_trace_id(prefix: str = "req") -> str:
    """生成带前缀的短链路追踪 ID（如 req_9f2a4c8d1e7b）。"""
    return f"{prefix}_{uuid4().hex[:12]}"


def get_trace_id() -> str:
    """读取当前上下文绑定的 trace_id。"""
    return trace_id_var.get()


def set_trace_id(trace_id: str) -> Token[str]:
    """绑定当前上下文的 trace_id 并返回用于恢复的 Token。"""
    return trace_id_var.set(trace_id)


def reset_trace_id(token: Token[str]) -> None:
    """清理或恢复上下文绑定的 trace_id。"""
    trace_id_var.reset(token)


def sanitize_log_value(value: Any, key_name: str | None = None) -> Any:
    """递归脱敏日志字段中的凭证、令牌与数据库连接串密码。"""
    if key_name:
        lowered = key_name.lower()
        if any(frag in lowered for frag in _SENSITIVE_KEY_FRAGMENTS):
            return "***"

    if isinstance(value, dict):
        return {str(k): sanitize_log_value(v, str(k)) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [sanitize_log_value(item) for item in value]
    if isinstance(value, str):
        return _DSN_CREDENTIAL_PATTERN.sub(r"://\1:***@", value)
    return value


class JSONLFormatter(logging.Formatter):
    """统一 JSON Lines（.jsonl）日志格式化器。"""

    def format(self, record: logging.LogRecord) -> str:
        """将 LogRecord 序列化为包含固定信封与 fields 的单行 JSON 字符串。"""
        ts = datetime.fromtimestamp(record.created, tz=UTC).isoformat().replace("+00:00", "Z")
        trace_id = getattr(record, "trace_id", None) or get_trace_id()
        event = getattr(record, "event", "app.log")
        raw_fields = getattr(record, "fields", None)
        fields = sanitize_log_value(raw_fields) if isinstance(raw_fields, dict) else {}

        payload: dict[str, Any] = {
            "ts": ts,
            "level": record.levelname,
            "event": event,
            "trace_id": trace_id,
            "logger": record.name,
            "msg": sanitize_log_value(record.getMessage()),
            "fields": fields,
        }
        return json.dumps(payload, ensure_ascii=False, default=str)


class ConsoleSingleLineFormatter(logging.Formatter):
    """终端 stdout 单行可读格式化器。"""

    def format(self, record: logging.LogRecord) -> str:
        """输出精炼单行日志，便于本地开发直接扫读。"""
        ts = datetime.fromtimestamp(record.created, tz=UTC).strftime("%H:%M:%S")
        trace_id = getattr(record, "trace_id", None) or get_trace_id()
        event = getattr(record, "event", "app.log")
        msg = sanitize_log_value(record.getMessage())
        return f"{ts} {record.levelname:<7} [{trace_id}] {event} - {msg}"


def _build_timed_handler(
    file_path: Path,
    level: int,
    backup_count: int,
    formatter: logging.Formatter,
) -> TimedRotatingFileHandler:
    handler = TimedRotatingFileHandler(
        filename=file_path,
        when="midnight",
        interval=1,
        backupCount=backup_count,
        encoding="utf-8",
        utc=True,
        delay=True,
    )
    handler.setLevel(level)
    handler.setFormatter(formatter)
    _MANAGED_HANDLERS.add(handler)
    return handler


def setup_logging(
    *,
    log_level: str | None = None,
    log_dir: Path | None = None,
    enable_file_handlers: bool = True,
) -> None:
    """幂等初始化后端结构化日志与文件轮转处理器。"""
    resolved_level_name = (log_level or settings.log_level or "INFO").upper()
    resolved_level = getattr(logging, resolved_level_name, logging.INFO)
    resolved_dir = log_dir or settings.log_dir

    app_logger = logging.getLogger("app")
    app_logger.setLevel(resolved_level)
    app_logger.propagate = False
    app_logger.disabled = False
    for name, existing_logger in logging.root.manager.loggerDict.items():
        if name.startswith("app.") and isinstance(existing_logger, logging.Logger):
            existing_logger.disabled = False

    # 幂等清理旧托管 Handler，避免热重载或测试重复挂载导致日志多倍打印
    for existing in list(app_logger.handlers):
        if existing in _MANAGED_HANDLERS:
            app_logger.removeHandler(existing)
            existing.close()
            _MANAGED_HANDLERS.discard(existing)

    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setLevel(resolved_level)
    console_handler.setFormatter(ConsoleSingleLineFormatter())
    _MANAGED_HANDLERS.add(console_handler)
    app_logger.addHandler(console_handler)

    if enable_file_handlers:
        resolved_dir.mkdir(parents=True, exist_ok=True)
        jsonl_formatter = JSONLFormatter()
        app_logger.addHandler(
            _build_timed_handler(
                resolved_dir / "app.jsonl",
                level=max(resolved_level, logging.INFO),
                backup_count=14,
                formatter=jsonl_formatter,
            )
        )
        app_logger.addHandler(
            _build_timed_handler(
                resolved_dir / "error.jsonl",
                level=logging.WARNING,
                backup_count=30,
                formatter=jsonl_formatter,
            )
        )


def log_event(
    logger: logging.Logger,
    level: int,
    event: str,
    msg: str,
    **fields: Any,
) -> None:
    """按统一事件契约写入结构化日志。"""
    logger.log(level, msg, extra={"event": event, "fields": fields})
