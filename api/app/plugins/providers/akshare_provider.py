"""AKShare 多通道数据源适配器（集成域名熔断、L1 故障转移与安全复权红线）。"""

from __future__ import annotations

import importlib
import logging
from collections.abc import Mapping, Sequence
from datetime import date
from decimal import Decimal
from typing import Any, Literal

from app.core.logging import log_event
from app.core.resilience import BreakerRegistry, UpstreamError, breaker_registry
from app.modules.market.kline_engine import DailyQuoteRecord
from app.plugins.providers.intraday_cache import IntradayCache, intraday_cache
from app.plugins.providers.normalizers import (
    ONE,
    align_adj_factors,
    compute_etf_adj_factors,
    compute_intraday_vwap,
    derive_cn_exchange,
    normalize_daily_quote_row,
    normalize_sina_hfq_factors,
    parse_trade_date,
    to_asset_id,
)

logger = logging.getLogger("app.providers.akshare")

AssetTypeLiteral = Literal["STOCK", "ETF", "INDEX"]


def _df_to_records(data: Any) -> list[dict[str, Any]]:
    """兼容 pandas.DataFrame 与纯 Python dict 列表格式提取。"""
    if data is None:
        return []
    if hasattr(data, "to_dict"):
        records = data.to_dict(orient="records")
        return [dict(r) for r in records]
    if isinstance(data, Sequence) and not isinstance(data, (str, bytes)):
        return [dict(r) for r in data if isinstance(r, Mapping)]
    return []


def _compact_date(value: str) -> str:
    return value.replace("-", "")[:8]


class AKShareProvider:
    """面向 A 股/ETF/指数的 AKShare 多域名适配与防断档容灾提供器。"""

    provider_id: str = "akshare"

    def __init__(
        self,
        *,
        breakers: BreakerRegistry = breaker_registry,
        cache: IntradayCache = intraday_cache,
        akshare_module: Any | None = None,
    ) -> None:
        self._breakers = breakers
        self._cache = cache
        self._ak = akshare_module

    def _get_ak(self) -> Any:
        if self._ak is None:
            self._ak = importlib.import_module("akshare")
        return self._ak

    def _log_fallback(
        self,
        *,
        domain: str,
        data_type: str,
        asset_id: str,
        fallback_to: str,
        err: UpstreamError,
    ) -> None:
        log_event(
            logger,
            logging.WARNING,
            "provider.fallback",
            f"通道降级 {domain} -> {fallback_to}",
            provider=self.provider_id,
            domain=domain,
            data_type=data_type,
            asset_id=asset_id,
            fallback_to=fallback_to,
            error_class=err.category,
        )

    def fetch_asset_list(self, asset_type: AssetTypeLiteral = "STOCK") -> list[dict[str, str]]:
        """拉取全市场股票、ETF 或指数静态代码与名称清单。"""
        ak = self._get_ak()
        if asset_type == "ETF":
            rows = self._breakers.execute(
                "sina",
                lambda: _df_to_records(ak.fund_etf_category_sina(symbol="ETF基金")),
                provider=self.provider_id,
                data_type="asset_list_etf",
            )
            return [
                {
                    "asset_id": to_asset_id(str(r.get("代码") or r.get("symbol") or ""), "ETF"),
                    "name": str(r.get("名称") or r.get("name") or "").strip(),
                    "asset_type": "ETF",
                }
                for r in rows
                if r.get("代码") or r.get("symbol")
            ]

        if asset_type == "INDEX":
            rows = self._breakers.execute(
                "sina",
                lambda: _df_to_records(ak.index_zh_spot_sina()),
                provider=self.provider_id,
                data_type="asset_list_index",
            )
            return [
                {
                    "asset_id": to_asset_id(str(r.get("代码") or r.get("symbol") or ""), "INDEX"),
                    "name": str(r.get("名称") or r.get("name") or "").strip(),
                    "asset_type": "INDEX",
                }
                for r in rows
                if r.get("代码") or r.get("symbol")
            ]

        rows = self._breakers.execute(
            "em_datacenter",
            lambda: _df_to_records(ak.stock_info_a_code_name()),
            provider=self.provider_id,
            data_type="asset_list_stock",
        )
        return [
            {
                "asset_id": to_asset_id(str(r.get("code") or r.get("代码") or ""), "STOCK"),
                "name": str(r.get("name") or r.get("名称") or "").strip(),
                "asset_type": "STOCK",
            }
            for r in rows
            if r.get("code") or r.get("代码")
        ]

    def fetch_asset_meta(self, asset_id: str) -> dict[str, Any]:
        """满足 DataProvider 协议：查询单只标的基础代码元信息。"""
        code = asset_id.split(".", 1)[0]
        for asset_type in ("STOCK", "ETF", "INDEX"):
            items = self.fetch_asset_list(asset_type)
            for item in items:
                if item["asset_id"].startswith(f"{code}."):
                    return item
        return {"asset_id": asset_id, "name": code, "asset_type": "STOCK"}

    def _fetch_stock_daily_sina(
        self, asset_id: str, start_date: str, end_date: str
    ) -> list[DailyQuoteRecord]:
        ak = self._get_ak()
        sina_symbol, _ = derive_cn_exchange(asset_id, "STOCK")
        compact_start = _compact_date(start_date)
        compact_end = _compact_date(end_date)

        raw_rows = self._breakers.execute(
            "sina",
            lambda: _df_to_records(
                ak.stock_zh_a_daily(
                    symbol=sina_symbol,
                    start_date=compact_start,
                    end_date=compact_end,
                    adjust="",
                )
            ),
            provider=self.provider_id,
            data_type="daily_stock",
            asset_id=asset_id,
        )
        factor_rows = self._breakers.execute(
            "sina",
            lambda: _df_to_records(ak.stock_zh_a_daily(symbol=sina_symbol, adjust="hfq-factor")),
            provider=self.provider_id,
            data_type="adj_factor_stock",
            asset_id=asset_id,
        )

        normalized_factors = normalize_sina_hfq_factors(factor_rows)
        trade_dates = [
            dt
            for r in raw_rows
            if (dt := parse_trade_date(r.get("date") or r.get("trade_date") or r.get("日期")))
            is not None
        ]
        aligned = align_adj_factors(trade_dates, normalized_factors)

        records: list[DailyQuoteRecord] = []
        for row in raw_rows:
            dt = parse_trade_date(row.get("date") or row.get("trade_date") or row.get("日期"))
            if dt is None:
                continue
            records.append(
                normalize_daily_quote_row(
                    row,
                    source="sina",
                    default_adj_factor=aligned.get(dt, ONE),
                )
            )
        return sorted(records, key=lambda r: r.trade_date)

    def _fetch_stock_daily_tx(
        self,
        asset_id: str,
        start_date: str,
        end_date: str,
        inherited_adj_factor: Decimal,
    ) -> list[DailyQuoteRecord]:
        ak = self._get_ak()
        sina_symbol, _ = derive_cn_exchange(asset_id, "STOCK")
        raw_rows = self._breakers.execute(
            "tx",
            lambda: _df_to_records(
                ak.stock_zh_a_hist_tx(
                    symbol=sina_symbol,
                    start_date=_compact_date(start_date),
                    end_date=_compact_date(end_date),
                    adjust="",
                )
            ),
            provider=self.provider_id,
            data_type="daily_stock_tx",
            asset_id=asset_id,
        )
        return sorted(
            [
                normalize_daily_quote_row(r, source="tx", default_adj_factor=inherited_adj_factor)
                for r in raw_rows
            ],
            key=lambda r: r.trade_date,
        )

    def _fetch_stock_daily_em(
        self,
        asset_id: str,
        start_date: str,
        end_date: str,
        inherited_adj_factor: Decimal,
    ) -> list[DailyQuoteRecord]:
        ak = self._get_ak()
        code = asset_id.split(".", 1)[0]
        raw_rows = self._breakers.execute(
            "em_push2",
            lambda: _df_to_records(
                ak.stock_zh_a_hist(
                    symbol=code,
                    period="daily",
                    start_date=_compact_date(start_date),
                    end_date=_compact_date(end_date),
                    adjust="",
                )
            ),
            provider=self.provider_id,
            data_type="daily_stock_em",
            asset_id=asset_id,
        )
        return sorted(
            [
                normalize_daily_quote_row(r, source="em", default_adj_factor=inherited_adj_factor)
                for r in raw_rows
            ],
            key=lambda r: r.trade_date,
        )

    def fetch_daily_quote_records(
        self,
        asset_id: str,
        start_date: str,
        end_date: str,
        *,
        asset_type: AssetTypeLiteral = "STOCK",
        is_incremental_non_ex_dividend: bool = True,
        inherited_adj_factor: Decimal = ONE,
    ) -> list[DailyQuoteRecord]:
        """获取标准日线记录列表，并在非除权日增量同步时严格遵循 L1 降级链与复权因子红线。"""
        ak = self._get_ak()
        if asset_type == "ETF":
            sina_symbol, _ = derive_cn_exchange(asset_id, "ETF")
            raw_rows = self._breakers.execute(
                "sina",
                lambda: _df_to_records(ak.fund_etf_hist_sina(symbol=sina_symbol)),
                provider=self.provider_id,
                data_type="daily_etf",
                asset_id=asset_id,
            )
            div_rows = self._breakers.execute(
                "sina",
                lambda: _df_to_records(ak.fund_etf_dividend_sina(symbol=sina_symbol)),
                provider=self.provider_id,
                data_type="dividend_etf",
                asset_id=asset_id,
            )
            etf_factors = compute_etf_adj_factors(raw_rows, div_rows)
            start_dt = parse_trade_date(start_date) or date.min
            end_dt = parse_trade_date(end_date) or date.max
            records: list[DailyQuoteRecord] = []
            for row in raw_rows:
                dt = parse_trade_date(row.get("date") or row.get("trade_date") or row.get("日期"))
                if dt is None or dt < start_dt or dt > end_dt:
                    continue
                records.append(
                    normalize_daily_quote_row(
                        row, source="sina", default_adj_factor=etf_factors.get(dt, ONE)
                    )
                )
            return sorted(records, key=lambda r: r.trade_date)

        if asset_type == "INDEX":
            sina_symbol, _ = derive_cn_exchange(asset_id, "INDEX")
            raw_rows = self._breakers.execute(
                "sina",
                lambda: _df_to_records(ak.index_zh_daily_sina(symbol=sina_symbol)),
                provider=self.provider_id,
                data_type="daily_index",
                asset_id=asset_id,
            )
            start_dt = parse_trade_date(start_date) or date.min
            end_dt = parse_trade_date(end_date) or date.max
            return sorted(
                [
                    normalize_daily_quote_row(r, source="index_sina", default_adj_factor=ONE)
                    for r in raw_rows
                    if (
                        dt := parse_trade_date(
                            r.get("date") or r.get("trade_date") or r.get("日期")
                        )
                    )
                    is not None
                    and start_dt <= dt <= end_dt
                ],
                key=lambda r: r.trade_date,
            )

        try:
            return self._fetch_stock_daily_sina(asset_id, start_date, end_date)
        except UpstreamError as sina_err:
            if not is_incremental_non_ex_dividend:
                raise

            self._log_fallback(
                domain="sina",
                data_type="daily_stock",
                asset_id=asset_id,
                fallback_to="tx",
                err=sina_err,
            )
            try:
                return self._fetch_stock_daily_tx(
                    asset_id, start_date, end_date, inherited_adj_factor
                )
            except UpstreamError as tx_err:
                self._log_fallback(
                    domain="tx",
                    data_type="daily_stock",
                    asset_id=asset_id,
                    fallback_to="em_push2",
                    err=tx_err,
                )
                return self._fetch_stock_daily_em(
                    asset_id, start_date, end_date, inherited_adj_factor
                )

    def fetch_daily_quotes(
        self, asset_id: str, start_date: str, end_date: str
    ) -> list[dict[str, Any]]:
        """满足 DataProvider 协议：以 dict 列表返回日线及复权因子数据。"""
        records = self.fetch_daily_quote_records(asset_id, start_date, end_date)
        return [
            {
                "trade_date": r.trade_date.isoformat(),
                "open": r.open,
                "high": r.high,
                "low": r.low,
                "close": r.close,
                "pre_close": r.pre_close,
                "volume": r.volume,
                "amount": r.amount,
                "turnover_rate": r.turnover_rate,
                "pct_change": r.pct_change,
                "adj_factor": r.adj_factor,
                "pe_ttm": r.pe_ttm,
                "pb": r.pb,
                "ps_ttm": r.ps_ttm,
                "dividend_yield": r.dividend_yield,
                "total_mv": r.total_mv,
            }
            for r in records
        ]

    def fetch_intraday(
        self,
        asset_id: str,
        *,
        asset_type: AssetTypeLiteral = "STOCK",
        pre_close: Decimal | None = None,
        use_cache: bool = True,
    ) -> list[dict[str, Any]]:
        """获取并缓存当日 1 分钟分时序列（支持 sina -> em_push2 主备无缝降级）。"""
        cache_key = f"{asset_id}:{asset_type}"
        if use_cache:
            cached = self._cache.get(cache_key)
            if cached is not None:
                return cached

        ak = self._get_ak()
        sina_symbol, _ = derive_cn_exchange(asset_id, asset_type)
        code = asset_id.split(".", 1)[0]

        try:
            raw_rows = self._breakers.execute(
                "sina",
                lambda: _df_to_records(ak.stock_zh_a_hist_min_sina(symbol=sina_symbol, period="1")),
                provider=self.provider_id,
                data_type=f"intraday_{asset_type.lower()}",
                asset_id=asset_id,
            )
        except UpstreamError as sina_err:
            self._log_fallback(
                domain="sina",
                data_type=f"intraday_{asset_type.lower()}",
                asset_id=asset_id,
                fallback_to="em_push2",
                err=sina_err,
            )

            def _call_em_min() -> list[dict[str, Any]]:
                if asset_type == "ETF":
                    return _df_to_records(ak.fund_etf_hist_min_em(symbol=code, period="1"))
                if asset_type == "INDEX":
                    return _df_to_records(ak.index_zh_a_hist_min_em(symbol=code, period="1"))
                return _df_to_records(ak.stock_zh_a_hist_min_em(symbol=code, period="1"))

            raw_rows = self._breakers.execute(
                "em_push2",
                _call_em_min,
                provider=self.provider_id,
                data_type=f"intraday_{asset_type.lower()}_em",
                asset_id=asset_id,
            )

        normalized = compute_intraday_vwap(raw_rows, asset_type=asset_type, pre_close=pre_close)
        if use_cache:
            self._cache.set(cache_key, normalized)
        return normalized
