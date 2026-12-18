"""应用全局配置模块。

从仓库根目录的 `.env` 或系统环境变量读取运行时配置，避免本机路径与敏感凭证硬编码。
"""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# NOTE: 后端运行目录通常位于 apps/finance-dashboard/api，因此同时兼容上层根目录与当前目录的 .env
_API_ROOT = Path(__file__).resolve().parents[2]
_PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """全局运行配置。"""

    model_config = SettingsConfigDict(
        env_file=(_PROJECT_ROOT / ".env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Finance Dashboard API"
    app_version: str = "0.1.4"
    env: str = "development"
    api_port: int = 8000
    database_url: str = "postgresql+psycopg://finance:change_me@localhost:5432/finance_dashboard"
    log_level: str = "INFO"
    log_dir: Path = _API_ROOT / "logs"
    slow_request_threshold_ms: int = 1000
    default_user_id: str = "default"
    enable_scheduler: bool = True
    enable_live_sync: bool = True


settings = Settings()
