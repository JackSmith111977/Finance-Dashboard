"""AKShare 多通道数据源适配器（集成域名熔断、L1 故障转移与安全复权红线）。"""

from __future__ import annotations

import importlib
import json
import logging
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal
from urllib.request import Request, urlopen

from app.core.logging import log_event
from app.core.resilience import BreakerRegistry, UpstreamError, breaker_registry
from app.modules.market.kline_engine import DailyQuoteRecord
from app.plugins.providers.intraday_cache import IntradayCache, intraday_cache
from app.plugins.providers.normalizers import (
    ONE,
    PRICE_QUANT,
    ZERO,
    align_adj_factors,
    compute_etf_adj_factors,
    compute_intraday_vwap,
    derive_cn_exchange,
    normalize_daily_quote_row,
    normalize_market_activity_cls,
    normalize_market_activity_legu,
    normalize_market_breadth_em_ulist,
    normalize_sina_hfq_factors,
    normalize_stock_valuation_row,
    parse_trade_date,
    parse_tx_realtime_quotes,
    to_decimal,
    to_pinyin_initials,
)

logger = logging.getLogger("app.providers.akshare")

AssetTypeLiteral = Literal["STOCK", "ETF", "INDEX"]
MARKET_OVERVIEW_CACHE_KEY = "CN_MARKET:OVERVIEW_SNAPSHOT"
MARKET_BREADTH_LAST_VALID_KEY = "CN_MARKET:LAST_VALID_BREADTH"
_CLS_OVERVIEW_URL = "https://x-quote.cls.cn/quote/index/home?app=CailianpressWeb&os=web&sv=7.7.5"
_EM_BREADTH_ULIST_URL = (
    "https://push2.eastmoney.com/api/qt/ulist.np/get"
    "?fltt=2&fields=f12,f14,f104,f105,f106&secids=1.000001,0.399001,0.899050"
)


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
        spot_http_get: Callable[[str], str] | None = None,
        json_http_get: Callable[[str], dict[str, Any]] | None = None,
    ) -> None:
        self._breakers = breakers
        self._cache = cache
        self._ak = akshare_module
        self._has_injected_ak: bool = akshare_module is not None
        self._spot_http_get = spot_http_get
        self._json_http_get = json_http_get

    @staticmethod
    def _default_spot_http_get(url: str) -> str:
        req = Request(
            url,
            headers={
                "Referer": "https://gu.qq.com/",
                "User-Agent": "Mozilla/5.0",
            },
        )
        with urlopen(req, timeout=6) as resp:  # noqa: S310
            raw = resp.read()
        return str(raw.decode("gbk", errors="replace"))

    @staticmethod
    def _default_json_http_get(url: str) -> dict[str, Any]:
        req = Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0",
                "Accept": "application/json, text/plain, */*",
            },
        )
        with urlopen(req, timeout=6) as resp:  # noqa: S310
            raw = resp.read().decode("utf-8", errors="replace")
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("JSON 接口响应非对象")
        return parsed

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

    @staticmethod
    def _build_asset_list_item(
        raw_code: Any,
        raw_name: Any,
        asset_type: AssetTypeLiteral,
    ) -> dict[str, str]:
        code_str = str(raw_code or "").strip()
        name_str = str(raw_name or "").strip()
        sina_symbol, exchange = derive_cn_exchange(code_str, asset_type)
        symbol = sina_symbol[2:] if sina_symbol[:2] in {"sh", "sz", "bj"} else sina_symbol
        return {
            "asset_id": f"{symbol}.{exchange}",
            "market": "CN",
            "exchange": exchange,
            "symbol": symbol,
            "name": name_str or symbol,
            "pinyin": to_pinyin_initials(name_str),
            "asset_type": asset_type,
        }

    def fetch_asset_list(self, asset_type: AssetTypeLiteral = "STOCK") -> list[dict[str, str]]:
        """拉取全市场股票、ETF 或指数静态代码与名称清单（含拼音首字母与交易所）。"""
        ak = self._get_ak()
        if asset_type == "ETF":
            rows = self._breakers.execute(
                "sina",
                lambda: _df_to_records(ak.fund_etf_category_sina(symbol="ETF基金")),
                provider=self.provider_id,
                data_type="asset_list_etf",
            )
            return [
                self._build_asset_list_item(
                    r.get("代码") or r.get("symbol"),
                    r.get("名称") or r.get("name"),
                    "ETF",
                )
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
                self._build_asset_list_item(
                    r.get("代码") or r.get("symbol"),
                    r.get("名称") or r.get("name"),
                    "INDEX",
                )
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
            self._build_asset_list_item(
                r.get("code") or r.get("代码"),
                r.get("name") or r.get("名称"),
                "STOCK",
            )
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
                ak.stock_zh_a_hist_sina(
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
            lambda: _df_to_records(
                ak.stock_zh_a_hist_sina(symbol=sina_symbol, adjust="hfq-factor")
            ),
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
                ak.stock_zh_a_hist_em(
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
                    return _df_to_records(ak.index_zh_hist_min_em(symbol=code, period="1"))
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

    def fetch_stock_valuation(self, asset_id: str) -> list[dict[str, Any]]:
        """拉取 A 股个股自 2018 年起逐日 PE(TTM)/PB/PS(TTM)/市值序列。"""
        ak = self._get_ak()
        code = asset_id.split(".", 1)[0]
        raw_rows = self._breakers.execute(
            "em_datacenter",
            lambda: _df_to_records(ak.stock_value_em(symbol=code)),
            provider=self.provider_id,
            data_type="valuation_stock",
            asset_id=asset_id,
        )
        cleaned: list[dict[str, Any]] = []
        for row in raw_rows:
            parsed = normalize_stock_valuation_row(row)
            if parsed is not None:
                cleaned.append(parsed)
        cleaned.sort(key=lambda item: item["trade_date"])
        return cleaned

    @staticmethod
    def _extract_index_amount_map(rows: Sequence[Mapping[str, Any]]) -> dict[date, Decimal]:
        """提取指数日线响应中的 (trade_date -> amount) 映射。"""
        result: dict[date, Decimal] = {}
        for row in rows:
            dt = parse_trade_date(row.get("date") or row.get("日期") or row.get("trade_date"))
            amt = to_decimal(row.get("amount") or row.get("成交额"))
            if dt is not None and amt is not None and amt >= ZERO:
                result[dt] = amt
        return result

    def fetch_realtime_quotes_batch(
        self,
        asset_specs: Sequence[tuple[str, AssetTypeLiteral]],
        *,
        use_cache: bool = True,
    ) -> dict[str, dict[str, Any]]:
        """通过腾讯批量行情接口单次拉取多只标的当日快照并按 SPOT:{asset_id} 独立缓存。"""
        results: dict[str, dict[str, Any]] = {}
        missing: list[tuple[str, str]] = []

        for asset_id, asset_type in asset_specs:
            cache_key = f"SPOT:{asset_id}"
            if use_cache:
                cached = self._cache.get(cache_key)
                if cached:
                    results[asset_id] = dict(cached[0])
                    continue
            sina_sym, _ = derive_cn_exchange(asset_id, asset_type)
            missing.append((sina_sym.lower(), asset_id))

        if not missing:
            return results

        # 离线单测传入 Mock AKShare 且未显式提供 spot_http_get 时跳过真实外网请求
        if self._has_injected_ak and self._spot_http_get is None:
            return results

        fetch_fn = self._spot_http_get or self._default_spot_http_get
        batch_size = 50
        for idx in range(0, len(missing), batch_size):
            chunk = missing[idx : idx + batch_size]
            sym_map = {sym: aid for sym, aid in chunk}
            query_syms = ",".join(sym for sym, _ in chunk)
            url = f"https://qt.gtimg.cn/q={query_syms}"
            raw_text = self._breakers.execute(
                "tx",
                lambda target_url=url: fetch_fn(target_url),
                provider=self.provider_id,
                data_type="realtime_spot_batch",
                asset_id=f"batch:{len(chunk)}",
            )
            parsed = parse_tx_realtime_quotes(raw_text, sym_map)
            for aid, spot in parsed.items():
                results[aid] = spot
                if use_cache:
                    self._cache.set(f"SPOT:{aid}", [spot])

        return results

    def fetch_market_overview_snapshot(self, *, use_cache: bool = True) -> dict[str, Any]:
        """并发抓取全市场涨平跌（乐咕）与两市成交额（优先腾讯当日批量快照，失败回退日线）。"""
        if use_cache:
            cached = self._cache.get(MARKET_OVERVIEW_CACHE_KEY)
            if cached:
                return dict(cached[0])

        ak = self._get_ak()
        today = date.today()
        start_compact = (today - timedelta(days=15)).strftime("%Y%m%d")
        end_compact = today.strftime("%Y%m%d")

        def _fetch_breadth() -> dict[str, Any] | None:
            # 离线单测注入 Mock AKShare 且未显式提供 json_http_get 时直接沿用 Mock 通道
            if self._has_injected_ak and self._json_http_get is None:
                raw = self._breakers.execute(
                    "legulegu",
                    lambda: _df_to_records(ak.stock_market_activity_legu()),
                    provider=self.provider_id,
                    data_type="market_breadth",
                )
                return normalize_market_activity_legu(raw)

            json_fetch = self._json_http_get or self._default_json_http_get

            # 主源：财联社轻量 JSON（约 0.26s，含全市场涨平跌与涨跌停）
            try:
                cls_payload = self._breakers.execute(
                    "cls",
                    lambda: json_fetch(_CLS_OVERVIEW_URL),
                    provider=self.provider_id,
                    data_type="market_breadth_cls",
                )
                parsed = normalize_market_activity_cls(cls_payload)
                if parsed is not None:
                    return parsed
            except UpstreamError as cls_err:
                self._log_fallback(
                    domain="cls",
                    data_type="market_breadth",
                    asset_id="CN_MARKET",
                    fallback_to="em_push2",
                    err=cls_err,
                )
            except Exception as exc:  # noqa: BLE001
                log_event(
                    logger,
                    logging.WARNING,
                    "provider.fallback",
                    f"财联社市场广度解析失败，降级东财指数家数: {exc}",
                    domain="cls",
                    fallback_to="em_push2",
                )

            # 备源 1：东财 push2 沪深北三大指数涨跌家数求和（约 0.27s）
            try:
                em_payload = self._breakers.execute(
                    "em_push2",
                    lambda: json_fetch(_EM_BREADTH_ULIST_URL),
                    provider=self.provider_id,
                    data_type="market_breadth_em",
                )
                parsed = normalize_market_breadth_em_ulist(em_payload)
                if parsed is not None:
                    return parsed
            except UpstreamError as em_err:
                self._log_fallback(
                    domain="em_push2",
                    data_type="market_breadth",
                    asset_id="CN_MARKET",
                    fallback_to="legulegu",
                    err=em_err,
                )
            except Exception as exc:  # noqa: BLE001
                log_event(
                    logger,
                    logging.WARNING,
                    "provider.fallback",
                    f"东财指数涨跌家数解析失败，降级乐咕兜底: {exc}",
                    domain="em_push2",
                    fallback_to="legulegu",
                )

            # 备源 2：乐咕兜底
            raw = self._breakers.execute(
                "legulegu",
                lambda: _df_to_records(ak.stock_market_activity_legu()),
                provider=self.provider_id,
                data_type="market_breadth",
            )
            return normalize_market_activity_legu(raw)

        def _fetch_index_amount(symbol: str, data_type: str) -> dict[date, Decimal]:
            try:
                raw = self._breakers.execute(
                    "tx",
                    lambda: _df_to_records(
                        ak.stock_zh_a_hist_tx(
                            symbol=symbol,
                            start_date=start_compact,
                            end_date=end_compact,
                            adjust="",
                        )
                    ),
                    provider=self.provider_id,
                    data_type=data_type,
                    asset_id=symbol,
                )
            except UpstreamError as tx_err:
                self._log_fallback(
                    domain="tx",
                    data_type=data_type,
                    asset_id=symbol,
                    fallback_to="em_push2",
                    err=tx_err,
                )
                raw = self._breakers.execute(
                    "em_push2",
                    lambda: _df_to_records(
                        ak.index_zh_daily_em(
                            symbol=symbol,
                            start_date=start_compact,
                            end_date=end_compact,
                        )
                    ),
                    provider=self.provider_id,
                    data_type=f"{data_type}_em",
                    asset_id=symbol,
                )
            return self._extract_index_amount_map(raw)

        def _fetch_turnover_pair() -> tuple[Decimal | None, Decimal | None, date | None]:
            try:
                spots = self.fetch_realtime_quotes_batch(
                    [("000001.SSE", "INDEX"), ("399001.SZSE", "INDEX")],
                    use_cache=use_cache,
                )
                sh_spot = spots.get("000001.SSE")
                sz_spot = spots.get("399001.SZSE")
                if (
                    sh_spot is not None
                    and sz_spot is not None
                    and sh_spot.get("amount") is not None
                    and sz_spot.get("amount") is not None
                    and sh_spot.get("trade_date") == sz_spot.get("trade_date")
                ):
                    amt_sum = (
                        Decimal(str(sh_spot["amount"])) + Decimal(str(sz_spot["amount"]))
                    ).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                    dt_val = parse_trade_date(sh_spot.get("trade_date"))
                    return amt_sum, None, dt_val
            except Exception as exc:  # noqa: BLE001
                log_event(
                    logger,
                    logging.WARNING,
                    "market.overview.spot_turnover_fallback",
                    f"实时批量两市成交额回退至日线接口: {exc}",
                    provider=self.provider_id,
                )

            with ThreadPoolExecutor(max_workers=2, thread_name_prefix="mkt-hist-amt") as sub_pool:
                f_sh = sub_pool.submit(_fetch_index_amount, "sh000001", "market_turnover_sh")
                f_sz = sub_pool.submit(_fetch_index_amount, "sz399001", "market_turnover_sz")
                sh_amounts = f_sh.result()
                sz_amounts = f_sz.result()

            common_dates = sorted(set(sh_amounts.keys()) & set(sz_amounts.keys()))
            if common_dates:
                t_dt = common_dates[-1]
                prev_sum: Decimal | None = None
                if len(common_dates) >= 2:
                    p_dt = common_dates[-2]
                    prev_sum = (sh_amounts[p_dt] + sz_amounts[p_dt]).quantize(
                        PRICE_QUANT, rounding=ROUND_HALF_UP
                    )
                return (
                    (sh_amounts[t_dt] + sz_amounts[t_dt]).quantize(
                        PRICE_QUANT, rounding=ROUND_HALF_UP
                    ),
                    prev_sum,
                    t_dt,
                )
            if sh_amounts and sz_amounts:
                sh_latest = max(sh_amounts.keys())
                sz_latest = max(sz_amounts.keys())
                t_dt = max(sh_latest, sz_latest)
                return (
                    (sh_amounts[sh_latest] + sz_amounts[sz_latest]).quantize(
                        PRICE_QUANT, rounding=ROUND_HALF_UP
                    ),
                    None,
                    t_dt,
                )
            return None, None, None

        breadth_data: dict[str, Any] | None = None
        total_amount: Decimal | None = None
        prev_total_amount: Decimal | None = None
        turnover_date: date | None = None
        errors: list[Exception] = []

        with ThreadPoolExecutor(max_workers=2, thread_name_prefix="mkt-overview") as pool:
            fut_breadth = pool.submit(_fetch_breadth)
            fut_turnover = pool.submit(_fetch_turnover_pair)

            try:
                breadth_data = fut_breadth.result()
            except Exception as exc:  # noqa: BLE001
                errors.append(exc)
                log_event(
                    logger,
                    logging.WARNING,
                    "market.overview.breadth_failed",
                    f"全市场涨平跌获取失败: {exc}",
                    provider=self.provider_id,
                )

            try:
                total_amount, prev_total_amount, turnover_date = fut_turnover.result()
            except Exception as exc:  # noqa: BLE001
                errors.append(exc)
                log_event(
                    logger,
                    logging.WARNING,
                    "market.overview.turnover_failed",
                    f"两市成交额获取失败: {exc}",
                    provider=self.provider_id,
                )

        breadth_stale = False
        if breadth_data is not None:
            if use_cache:
                self._cache.set(
                    MARKET_BREADTH_LAST_VALID_KEY,
                    [breadth_data],
                    ttl_sec=24 * 3600,
                )
        elif use_cache:
            # 上游广度偶发全部失败时，优先复用最近 24h 有效快照保底并标注 stale，避免页面误显 0/0/0
            last_valid = self._cache.get(MARKET_BREADTH_LAST_VALID_KEY)
            if last_valid:
                breadth_data = dict(last_valid[0])
                breadth_stale = True

        if breadth_data is None and total_amount is None:
            if errors and isinstance(errors[0], UpstreamError):
                raise errors[0]
            raise UpstreamError(
                "TRANSIENT",
                "cls",
                f"全市场涨平跌与两市成交额均获取失败: {errors[0] if errors else 'empty'}",
            )

        as_of_date = (
            breadth_data.get("as_of_date")
            if breadth_data and breadth_data.get("as_of_date")
            else (turnover_date.isoformat() if turnover_date is not None else None)
        )
        snapshot: dict[str, Any] = {
            "up_count": breadth_data["up_count"] if breadth_data is not None else None,
            "flat_count": breadth_data["flat_count"] if breadth_data is not None else None,
            "down_count": breadth_data["down_count"] if breadth_data is not None else None,
            "limit_up_count": breadth_data.get("limit_up_count")
            if breadth_data is not None
            else None,
            "limit_down_count": breadth_data.get("limit_down_count")
            if breadth_data is not None
            else None,
            "activity_pct": breadth_data.get("activity_pct") if breadth_data is not None else None,
            "total_amount": total_amount,
            "prev_total_amount": prev_total_amount,
            "as_of_date": as_of_date,
            "breadth_stale": breadth_stale,
            "breadth_unavailable": breadth_data is None,
        }
        if use_cache:
            is_complete = (
                breadth_data is not None and not breadth_stale and total_amount is not None
            )
            partial_ttl = 15 if breadth_data is None else 60
            self._cache.set(
                MARKET_OVERVIEW_CACHE_KEY,
                [snapshot],
                ttl_sec=None if is_complete else partial_ttl,
            )
        return snapshot
