"""外部数据源适配器及工具函数导出，并完成内置 AKShare 提供器注册。"""

from app.core.registry import plugin_registry
from app.plugins.providers.akshare_provider import (
    MARKET_BREADTH_LAST_VALID_KEY,
    MARKET_OVERVIEW_CACHE_KEY,
    AKShareProvider,
)
from app.plugins.providers.financial_provider import (
    FinancialProvider,
    FinancialStatementPayload,
    financial_provider,
)
from app.plugins.providers.intraday_cache import IntradayCache, intraday_cache
from app.plugins.providers.normalizers import (
    align_adj_factors,
    compute_adj_aware_prev_close_and_pct,
    compute_etf_adj_factors,
    compute_intraday_vwap,
    derive_cn_exchange,
    derive_missing_daily_changes,
    normalize_daily_quote_row,
    normalize_market_activity_cls,
    normalize_market_activity_legu,
    normalize_market_breadth_em_ulist,
    normalize_sina_hfq_factors,
    normalize_stock_valuation_row,
    parse_tx_realtime_quotes,
    to_asset_id,
    to_decimal,
    to_pinyin_initials,
)

akshare_provider = AKShareProvider()
plugin_registry.register_data_provider(akshare_provider)

__all__ = [
    "AKShareProvider",
    "FinancialProvider",
    "FinancialStatementPayload",
    "IntradayCache",
    "MARKET_BREADTH_LAST_VALID_KEY",
    "MARKET_OVERVIEW_CACHE_KEY",
    "akshare_provider",
    "financial_provider",
    "align_adj_factors",
    "compute_adj_aware_prev_close_and_pct",
    "compute_etf_adj_factors",
    "compute_intraday_vwap",
    "derive_cn_exchange",
    "derive_missing_daily_changes",
    "intraday_cache",
    "normalize_daily_quote_row",
    "normalize_market_activity_cls",
    "normalize_market_activity_legu",
    "normalize_market_breadth_em_ulist",
    "normalize_sina_hfq_factors",
    "normalize_stock_valuation_row",
    "parse_tx_realtime_quotes",
    "to_asset_id",
    "to_decimal",
    "to_pinyin_initials",
]
