"""AKShare 多源清洗、因子归并、分时缓存与 L1 降级红线离线单元测试。"""

from __future__ import annotations

import json
import logging
from datetime import date
from decimal import Decimal
from typing import Any

import pytest

from app.core.logging import setup_logging
from app.core.resilience import BreakerRegistry, UpstreamError
from app.plugins.providers import (
    AKShareProvider,
    IntradayCache,
    align_adj_factors,
    compute_etf_adj_factors,
    compute_intraday_vwap,
    derive_cn_exchange,
    normalize_daily_quote_row,
    normalize_sina_hfq_factors,
    to_asset_id,
)


class _FakeClock:
    def __init__(self, now: float = 100.0) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class _MockAKShare:
    def __init__(self) -> None:
        self.calls: list[str] = []
        self.fail_sina = False
        self.fail_tx = False

    def stock_zh_a_daily(
        self, *, symbol: str, start_date: str = "", end_date: str = "", adjust: str = ""
    ) -> list[dict[str, Any]]:
        self.calls.append(f"sina:{symbol}:{adjust}")
        if self.fail_sina:
            raise TimeoutError("sina read timeout")
        if adjust == "hfq-factor":
            return [
                {"date": "1900-01-01", "hfq_factor": "1.0"},
                {"date": "2026-03-02", "hfq_factor": "1.250000"},
            ]
        return [
            {
                "date": "2026-03-03",
                "open": 10.0,
                "high": 10.5,
                "low": 9.8,
                "close": 10.2,
                "volume": 50000,
                "amount": 510000,
                "turnover": 0.012,
            }
        ]

    def stock_zh_a_hist_tx(
        self, *, symbol: str, start_date: str = "", end_date: str = "", adjust: str = ""
    ) -> list[dict[str, Any]]:
        self.calls.append(f"tx:{symbol}")
        if self.fail_tx:
            raise RuntimeError("403 Forbidden")
        return [
            {
                "date": "2026-03-03",
                "open": 10.0,
                "high": 10.5,
                "low": 9.8,
                "close": 10.2,
                "volume": 500,
                "amount": 510000,
            }
        ]

    def stock_zh_a_hist(
        self,
        *,
        symbol: str,
        period: str = "daily",
        start_date: str = "",
        end_date: str = "",
        adjust: str = "",
    ) -> list[dict[str, Any]]:
        self.calls.append(f"em:{symbol}")
        return [
            {
                "日期": "2026-03-03",
                "开盘": 10.0,
                "最高": 10.5,
                "最低": 9.8,
                "收盘": 10.2,
                "成交量": 500,
                "成交额": 510000,
                "换手率": 1.25,
                "涨跌幅": 2.0,
            }
        ]

    def stock_zh_a_hist_min_sina(self, *, symbol: str, period: str = "1") -> list[dict[str, Any]]:
        self.calls.append(f"min_sina:{symbol}")
        if self.fail_sina:
            raise RuntimeError("429 Too Many Requests")
        return [
            {"day": "2026-03-03 09:30:00", "close": 10.0, "volume": 100, "amount": 1000},
            {"day": "2026-03-03 09:31:00", "close": 10.2, "volume": 200, "amount": 2040},
        ]

    def stock_zh_a_hist_min_em(self, *, symbol: str, period: str = "1") -> list[dict[str, Any]]:
        self.calls.append(f"min_em:{symbol}")
        return [
            {"时间": "2026-03-03 09:30:00", "收盘": 10.0, "成交量": 100, "成交额": 1000},
            {"时间": "2026-03-03 09:31:00", "收盘": 10.4, "成交量": 100, "成交额": 1040},
        ]


def test_exchange_derivation_factors_and_unit_normalization() -> None:
    """校验 A 股/ETF/指数交易所推导、1900 哨兵过滤、ETF 反推与单位清洗。"""
    assert derive_cn_exchange("600519", "STOCK") == ("sh600519", "SSE")
    assert derive_cn_exchange("000001", "STOCK") == ("sz000001", "SZSE")
    assert derive_cn_exchange("830799", "STOCK") == ("bj830799", "BSE")
    assert derive_cn_exchange("510300", "ETF") == ("sh510300", "SSE")
    assert derive_cn_exchange("159915", "ETF") == ("sz159915", "SZSE")
    assert to_asset_id("399001", "INDEX") == "399001.SZSE"

    factors = normalize_sina_hfq_factors(
        [
            {"date": "1900-01-01", "hfq_factor": "0.5"},
            {"date": "2026-03-02", "hfq_factor": "1.2"},
            {"date": "2026-03-04", "hfq_factor": "1.1"},
        ]
    )
    assert factors == [
        (date(2026, 3, 2), Decimal("1.200000")),
        (date(2026, 3, 4), Decimal("1.200000")),
    ]
    aligned = align_adj_factors(
        [date(2026, 3, 1), date(2026, 3, 3), date(2026, 3, 5)],
        factors,
    )
    assert aligned[date(2026, 3, 1)] == Decimal("1.000000")
    assert aligned[date(2026, 3, 3)] == Decimal("1.200000")

    etf_factors = compute_etf_adj_factors(
        [{"date": "2026-03-02", "close": 2.0}, {"date": "2026-03-03", "close": 1.8}],
        [{"ex_date": "2026-03-03", "dividend": 0.2}],
    )
    assert etf_factors[date(2026, 3, 2)] == Decimal("1.000000")
    assert etf_factors[date(2026, 3, 3)] == Decimal("1.111111")

    em_row = normalize_daily_quote_row(
        {
            "日期": "2026-03-03",
            "收盘": "10.50",
            "成交量": "120",
            "换手率": "2.50",
            "涨跌幅": "3.20",
            "股息率": "1.80",
            "pe_ttm": float("nan"),
        },
        source="em",
    )
    assert em_row.volume == Decimal("12000.0000")
    assert em_row.turnover_rate == Decimal("0.025000")
    assert em_row.pct_change == Decimal("0.032000")
    assert em_row.dividend_yield == Decimal("0.018000")
    assert em_row.pe_ttm is None


def test_intraday_vwap_and_cache_ttl() -> None:
    """校验个股累计 VWAP 精度、指数均价强制为空及 60s TTL 内存缓存。"""
    stock_bars = compute_intraday_vwap(
        [
            {"day": "2026-03-03 09:30:00", "close": "10.00", "volume": "100", "amount": "1000"},
            {"day": "2026-03-03 09:31:00", "close": "10.20", "volume": "200", "amount": "2040"},
        ],
        asset_type="STOCK",
        pre_close=Decimal("10.00"),
    )
    assert stock_bars[1]["avg_price"] == Decimal("10.1333")
    assert stock_bars[1]["pct_change"] == Decimal("0.020000")

    index_bars = compute_intraday_vwap(
        [{"day": "2026-03-03 09:30:00", "close": "3500.00", "volume": "100", "amount": "1000"}],
        asset_type="INDEX",
    )
    assert index_bars[0]["avg_price"] is None

    clock = _FakeClock()
    cache = IntradayCache(default_ttl_sec=60, clock_fn=clock)
    cache.set("600519.SSE:STOCK", stock_bars)
    assert cache.get("600519.SSE:STOCK") is not None
    clock.advance(59.9)
    assert cache.get("600519.SSE:STOCK") is not None
    clock.advance(0.2)
    assert cache.get("600519.SSE:STOCK") is None


def test_akshare_provider_failover_and_adj_factor_redline(tmp_path) -> None:
    """校验增量非除权日 sina->tx->em 降级并继承因子；全量同步严禁 fallback 造假。"""
    setup_logging(log_dir=tmp_path, log_level="INFO")
    clock = _FakeClock()
    breakers = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )
    cache = IntradayCache(default_ttl_sec=60, clock_fn=clock)
    fake_ak = _MockAKShare()
    provider = AKShareProvider(breakers=breakers, cache=cache, akshare_module=fake_ak)

    primary = provider.fetch_daily_quote_records("600519.SSE", "2026-03-01", "2026-03-03")
    assert primary[0].adj_factor == Decimal("1.250000")

    fake_ak.fail_sina = True
    fake_ak.fail_tx = True
    fallback_rows = provider.fetch_daily_quote_records(
        "600519.SSE",
        "2026-03-03",
        "2026-03-03",
        is_incremental_non_ex_dividend=True,
        inherited_adj_factor=Decimal("1.250000"),
    )
    assert fallback_rows[0].adj_factor == Decimal("1.250000")
    assert fallback_rows[0].volume == Decimal("50000.0000")

    with pytest.raises(UpstreamError):
        provider.fetch_daily_quote_records(
            "600519.SSE",
            "2026-03-01",
            "2026-03-03",
            is_incremental_non_ex_dividend=False,
        )

    intraday = provider.fetch_intraday("600519.SSE", asset_type="STOCK")
    assert len(intraday) == 2
    assert intraday[1]["avg_price"] == Decimal("10.2000")

    cached_again = provider.fetch_intraday("600519.SSE", asset_type="STOCK")
    assert cached_again == intraday
    assert fake_ak.calls.count("min_em:600519") == 1

    for handler in logging.getLogger("app").handlers:
        handler.flush()
    events = [
        json.loads(line)["event"]
        for line in (tmp_path / "app.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    setup_logging(enable_file_handlers=False)
    assert "provider.fallback" in events
