"""外部数据源适配器及工具函数导出，并完成内置 AKShare 提供器注册。"""

from app.core.registry import plugin_registry
from app.plugins.providers.akshare_provider import AKShareProvider
from app.plugins.providers.intraday_cache import IntradayCache, intraday_cache
from app.plugins.providers.normalizers import (
    align_adj_factors,
    compute_etf_adj_factors,
    compute_intraday_vwap,
    derive_cn_exchange,
    normalize_daily_quote_row,
    normalize_sina_hfq_factors,
    to_asset_id,
    to_decimal,
)

akshare_provider = AKShareProvider()
plugin_registry.register_data_provider(akshare_provider)

__all__ = [
    "AKShareProvider",
    "IntradayCache",
    "akshare_provider",
    "align_adj_factors",
    "compute_etf_adj_factors",
    "compute_intraday_vwap",
    "derive_cn_exchange",
    "intraday_cache",
    "normalize_daily_quote_row",
    "normalize_sina_hfq_factors",
    "to_asset_id",
    "to_decimal",
]
