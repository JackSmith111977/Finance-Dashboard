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

    def stock_zh_a_hist_sina(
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

    def stock_zh_a_hist_em(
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
    assert stock_bars[1]["open"] == Decimal("10.2000")
    assert stock_bars[1]["high"] == Decimal("10.2000")
    assert stock_bars[1]["low"] == Decimal("10.2000")

    cross_day_bars = compute_intraday_vwap(
        [
            {"day": "2026-03-02 15:00:00", "close": "10.00", "volume": "500", "amount": "5000"},
            {"day": "2026-03-03 09:30:00", "close": "11.00", "volume": "100", "amount": "1100"},
        ],
        asset_type="STOCK",
        pre_close=Decimal("10.00"),
    )
    assert cross_day_bars[1]["avg_price"] == Decimal("11.0000")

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


def test_cn_market_intraday_ttl_schedule() -> None:
    """校验交易时段感知动态 TTL：盘中 25s、午休至 12:55、盘后及周末延长至 6 小时。"""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from app.plugins.providers.intraday_cache import compute_cn_market_intraday_ttl

    cn_tz = ZoneInfo("Asia/Shanghai")
    # 2026-12-10 周四盘中 10:30
    assert compute_cn_market_intraday_ttl(datetime(2026, 12, 10, 10, 30, tzinfo=cn_tz)) == 25
    # 周四午休 12:00 -> 距 12:55 约 55 分钟 (3300s)
    assert compute_cn_market_intraday_ttl(datetime(2026, 12, 10, 12, 0, tzinfo=cn_tz)) == 3300
    # 周四盘后 16:00 -> 6 小时 (21600s)
    assert compute_cn_market_intraday_ttl(datetime(2026, 12, 10, 16, 0, tzinfo=cn_tz)) == 21600
    # 周六 -> 6 小时
    assert compute_cn_market_intraday_ttl(datetime(2026, 12, 12, 10, 30, tzinfo=cn_tz)) == 21600


def test_derive_missing_daily_changes_and_ex_dividend_protection() -> None:
    """校验跨常规日、跨除权日（因子跳变防假暴跌）与增量前置日推导的 prev_close 与 change_pct。"""
    from app.modules.market.kline_engine import DailyQuoteRecord
    from app.plugins.providers import derive_missing_daily_changes

    raw_records = [
        DailyQuoteRecord(
            trade_date=date(2026, 3, 2),
            close=Decimal("20.0000"),
            adj_factor=Decimal("1.000000"),
        ),
        DailyQuoteRecord(
            trade_date=date(2026, 3, 3),
            close=Decimal("20.5000"),
            adj_factor=Decimal("1.000000"),
        ),
        # 10 送 10 除权日：收盘价 10.25 对应因子翻倍为 2.0，真实涨幅应为 0%
        DailyQuoteRecord(
            trade_date=date(2026, 3, 4),
            close=Decimal("10.2500"),
            adj_factor=Decimal("2.000000"),
        ),
    ]
    derived = derive_missing_daily_changes(raw_records)
    assert derived[0].pre_close is None
    assert derived[0].pct_change is None
    assert derived[1].pre_close == Decimal("20.0000")
    assert derived[1].pct_change == Decimal("0.025000")
    assert derived[2].pre_close == Decimal("10.2500")
    assert derived[2].pct_change == Decimal("0.000000")

    # 增量窗口仅包含单日时，结合库中前一日 prior_quote 同样能推导出前收与涨跌幅
    incremental = derive_missing_daily_changes(
        [
            DailyQuoteRecord(
                trade_date=date(2026, 3, 5),
                close=Decimal("10.7625"),
                adj_factor=Decimal("2.000000"),
            )
        ],
        prior_quote=(Decimal("10.2500"), Decimal("2.000000")),
    )
    assert incremental[0].pre_close == Decimal("10.2500")
    assert incremental[0].pct_change == Decimal("0.050000")


def test_market_activity_legu_and_overview_snapshot_fallback() -> None:
    """校验乐咕全市场涨平跌解析、沪深两市成交额日期对齐、缓存复用与单通道故障降级。"""
    from app.plugins.providers import normalize_market_activity_legu

    parsed = normalize_market_activity_legu(
        [
            {"item": "上涨", "value": 4362.0},
            {"item": "平盘", "value": 113.0},
            {"item": "下跌", "value": 747.0},
            {"item": "统计日期", "value": "2026-12-10 15:00:00"},
        ]
    )
    assert parsed == {
        "up_count": 4362,
        "flat_count": 113,
        "down_count": 747,
        "as_of_date": "2026-12-10",
    }

    parsed_rich = normalize_market_activity_legu(
        [
            {"item": "上涨", "value": 3800},
            {"item": "平盘", "value": 120},
            {"item": "下跌", "value": 1100},
            {"item": "涨停", "value": 85},
            {"item": "跌停", "value": 9},
            {"item": "活跃度", "value": "74.25%"},
            {"item": "统计日期", "value": "2026-12-10 15:00:00"},
        ]
    )
    assert parsed_rich is not None
    assert parsed_rich["limit_up_count"] == 85
    assert parsed_rich["limit_down_count"] == 9
    assert parsed_rich["activity_pct"] == Decimal("0.7425")

    class _OverviewMockAK:
        def __init__(self) -> None:
            self.legu_calls = 0
            self.tx_calls = 0
            self.em_calls = 0
            self.fail_legu = False
            self.fail_tx = False

        def stock_market_activity_legu(self) -> list[dict[str, Any]]:
            self.legu_calls += 1
            if self.fail_legu:
                raise TimeoutError("legu timeout")
            return [
                {"item": "上涨", "value": 3200},
                {"item": "平盘", "value": 100},
                {"item": "下跌", "value": 1800},
                {"item": "统计日期", "value": "2026-12-10 15:00:00"},
            ]

        def stock_zh_a_hist_tx(
            self,
            *,
            symbol: str,
            start_date: str = "",
            end_date: str = "",
            adjust: str = "",
        ) -> list[dict[str, Any]]:
            _ = (start_date, end_date, adjust)
            self.tx_calls += 1
            if self.fail_tx:
                raise TimeoutError("tx timeout")
            if symbol == "sh000001":
                return [
                    {"date": "2026-12-09", "amount": 600000000000},
                    {"date": "2026-12-10", "amount": 800000000000},
                ]
            return [
                {"date": "2026-12-09", "amount": 700000000000},
                {"date": "2026-12-10", "amount": 900000000000},
            ]

        def index_zh_daily_em(
            self, *, symbol: str, start_date: str = "", end_date: str = ""
        ) -> list[dict[str, Any]]:
            _ = (start_date, end_date)
            self.em_calls += 1
            if symbol == "sh000001":
                return [{"date": "2026-12-10", "amount": 810000000000}]
            return [{"date": "2026-12-10", "amount": 910000000000}]

    clock = _FakeClock()
    breakers = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )
    cache = IntradayCache(default_ttl_sec=6 * 3600, clock_fn=clock)
    mock_ak = _OverviewMockAK()
    provider = AKShareProvider(breakers=breakers, cache=cache, akshare_module=mock_ak)

    snap1 = provider.fetch_market_overview_snapshot(use_cache=True)
    assert snap1["up_count"] == 3200
    assert snap1["flat_count"] == 100
    assert snap1["down_count"] == 1800
    assert snap1["total_amount"] == Decimal("1700000000000.0000")
    assert snap1["prev_total_amount"] == Decimal("1300000000000.0000")
    assert snap1["as_of_date"] == "2026-12-10"
    assert mock_ak.tx_calls == 2
    assert mock_ak.em_calls == 0

    # 命中缓存不再触发上游请求
    snap2 = provider.fetch_market_overview_snapshot(use_cache=True)
    assert snap2 == snap1
    assert mock_ak.legu_calls == 1

    # tx 失败时回退至 em_push2；且 legu 同时失败构成半成功降级（仅缓存 60s 而非 6h）
    cache.clear()
    mock_ak.fail_tx = True
    mock_ak.fail_legu = True
    snap3 = provider.fetch_market_overview_snapshot(use_cache=True)
    assert snap3["up_count"] is None
    assert snap3["total_amount"] == Decimal("1720000000000.0000")
    assert mock_ak.em_calls == 2
    clock.advance(61.0)
    assert cache.get("CN_MARKET:OVERVIEW_SNAPSHOT") is None


def test_parse_tx_realtime_quotes_and_batch_spot_cache() -> None:
    """校验腾讯批量实时快照解析单位换算与 SPOT:{asset_id} 缓存单次合并拉取。"""
    from app.plugins.providers import parse_tx_realtime_quotes

    def _make_tx_line(
        var_sym: str,
        name: str,
        code: str,
        px: str,
        prev: str,
        op: str,
        vol_hand: str,
        ts: str,
        hi: str,
        lo: str,
        amt_wan: str,
        turn: str,
        pe: str,
        mv_yi: str,
        pb: str,
    ) -> str:
        fields = [""] * 48
        fields[1] = name
        fields[2] = code
        fields[3] = px
        fields[4] = prev
        fields[5] = op
        fields[6] = vol_hand
        fields[30] = ts
        fields[33] = hi
        fields[34] = lo
        fields[37] = amt_wan
        fields[38] = turn
        fields[39] = pe
        fields[45] = mv_yi
        fields[46] = pb
        return f'v_{var_sym}="' + "~".join(fields) + '";'

    sample_text = "\n".join(
        [
            _make_tx_line(
                "sh600036",
                "招商银行",
                "600036",
                "42.51",
                "42.47",
                "42.65",
                "1043899",
                "20261211160212",
                "42.98",
                "42.39",
                "445788",
                "0.51",
                "7.01",
                "10720.96",
                "0.91",
            ),
            _make_tx_line(
                "sh515220",
                "煤炭ETF",
                "515220",
                "1.179",
                "1.174",
                "1.169",
                "4964268",
                "20261211160211",
                "1.187",
                "1.167",
                "58520",
                "9.28",
                "",
                "63.06",
                "0.00",
            ),
        ]
    )

    parsed = parse_tx_realtime_quotes(
        sample_text, {"sh600036": "600036.SSE", "sh515220": "515220.SSE"}
    )
    assert set(parsed.keys()) == {"600036.SSE", "515220.SSE"}
    cmb = parsed["600036.SSE"]
    assert cmb["trade_date"] == "2026-12-11"
    assert cmb["close"] == Decimal("42.5100")
    assert cmb["volume"] == Decimal("104389900.0000")
    assert cmb["amount"] == Decimal("4457880000.0000")
    assert cmb["turnover_rate"] == Decimal("0.005100")
    assert cmb["pe_ttm"] == Decimal("7.0100")
    assert cmb["pb"] == Decimal("0.9100")
    assert cmb["total_market_cap"] == Decimal("1072096000000.0000")

    etf = parsed["515220.SSE"]
    assert etf["pe_ttm"] is None
    assert etf["pb"] is None

    http_calls: list[str] = []

    def _fake_http_get(url: str) -> str:
        http_calls.append(url)
        return sample_text

    clock = _FakeClock()
    breakers = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )
    cache = IntradayCache(default_ttl_sec=60, clock_fn=clock)
    provider = AKShareProvider(breakers=breakers, cache=cache, spot_http_get=_fake_http_get)

    batch1 = provider.fetch_realtime_quotes_batch(
        [("600036.SSE", "STOCK"), ("515220.SSE", "ETF")], use_cache=True
    )
    assert len(batch1) == 2
    assert len(http_calls) == 1
    assert "sh600036,sh515220" in http_calls[0]

    # 二次查询全命中 SPOT 缓存，不再发 HTTP 请求
    batch2 = provider.fetch_realtime_quotes_batch(
        [("600036.SSE", "STOCK"), ("515220.SSE", "ETF")], use_cache=True
    )
    assert batch2 == batch1
    assert len(http_calls) == 1


def test_fetch_realtime_quotes_batch_runs_after_lazy_ak_load(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """校验未注入 mock akshare 的生产实例即使已懒加载 _ak，仍会正常请求批量实时快照。"""
    from app.plugins.providers import AKShareProvider
    from app.plugins.providers.intraday_cache import IntradayCache

    clock = _FakeClock()
    breakers = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )
    cache = IntradayCache(default_ttl_sec=60, clock_fn=clock)
    provider = AKShareProvider(breakers=breakers, cache=cache)
    # 模拟真实生产环境下 _get_ak() 已懒加载写入 self._ak
    provider._ak = object()

    http_calls: list[str] = []
    sample_line = (
        'v_sh600036="1~招商银行~600036~42.51~42.30~42.35~1043899~'
        + "~".join(["0"] * 23)
        + "~20261211160212~0.21~0.50~42.98~42.39~42.51/1043899/4457880000~"
        '1043899~445788~0.51~7.01~~42.98~42.39~1.39~10720.96~10720.96~0.91";'
    )

    def _mock_default_get(url: str) -> str:
        http_calls.append(url)
        return sample_line

    monkeypatch.setattr(AKShareProvider, "_default_spot_http_get", staticmethod(_mock_default_get))

    fetched = provider.fetch_realtime_quotes_batch([("600036.SSE", "STOCK")], use_cache=True)
    assert len(http_calls) == 1
    assert "600036.SSE" in fetched
    assert fetched["600036.SSE"]["close"] == Decimal("42.5100")
    cached = cache.get("SPOT:600036.SSE")
    assert cached is not None
    assert cached[0]["close"] == Decimal("42.5100")


def test_parse_tx_realtime_quotes_order_book_and_index_guard() -> None:
    """校验腾讯实时快照五档盘口、委比/委差、内外盘、量比、涨跌停价与指数空盘口边界。"""
    from app.plugins.providers import parse_tx_realtime_quotes

    stk_fields = [""] * 52
    stk_fields[1] = "招商银行"
    stk_fields[2] = "600036"
    stk_fields[3] = "42.51"
    stk_fields[4] = "42.00"
    stk_fields[5] = "42.10"
    stk_fields[6] = "1000000"
    stk_fields[7] = "580000"  # 外盘
    stk_fields[8] = "420000"  # 内盘
    # 买一~买五：总买 600 手
    stk_fields[9:19] = [
        "42.50",
        "200",
        "42.49",
        "150",
        "42.48",
        "100",
        "42.47",
        "100",
        "42.46",
        "50",
    ]
    # 卖一~卖五：总卖 400 手
    stk_fields[19:29] = [
        "42.51",
        "100",
        "42.52",
        "100",
        "42.53",
        "100",
        "42.54",
        "50",
        "42.55",
        "50",
    ]
    stk_fields[30] = "20261216143015"
    stk_fields[33] = "42.90"
    stk_fields[34] = "41.90"
    stk_fields[37] = "425000"
    stk_fields[38] = "0.52"
    stk_fields[39] = "7.01"
    stk_fields[43] = "2.38"  # 振幅%
    stk_fields[44] = "8800.50"  # 流通市值(亿)
    stk_fields[45] = "10720.96"
    stk_fields[46] = "0.91"
    stk_fields[47] = "46.20"  # 涨停价
    stk_fields[48] = "37.80"  # 跌停价
    stk_fields[49] = "1.35"  # 量比

    idx_fields = [""] * 50
    idx_fields[1] = "上证指数"
    idx_fields[2] = "000001"
    idx_fields[3] = "3350.00"
    idx_fields[4] = "3320.00"
    idx_fields[5] = "3325.00"
    idx_fields[6] = "5000000"
    idx_fields[9:29] = ["0"] * 20
    idx_fields[30] = "20261216143015"
    idx_fields[33] = "3360.00"
    idx_fields[34] = "3310.00"
    idx_fields[37] = "75000000"
    idx_fields[43] = "1.51"

    raw = f'v_sh600036="{"~".join(stk_fields)}";\nv_sh000001="{"~".join(idx_fields)}";'
    parsed = parse_tx_realtime_quotes(raw, {"sh600036": "600036.SSE", "sh000001": "000001.SSE"})
    cmb = parsed["600036.SSE"]
    assert len(cmb["bids"]) == 5
    assert len(cmb["asks"]) == 5
    assert cmb["bids"][0] == {"price": Decimal("42.5000"), "volume": 200}
    assert cmb["asks"][4] == {"price": Decimal("42.5500"), "volume": 50}
    # (600 - 400) / (600 + 400) = 0.2000
    assert cmb["bid_ask_diff"] == 200
    assert cmb["bid_ask_ratio"] == Decimal("0.2000")
    assert cmb["outer_vol"] == 580000
    assert cmb["inner_vol"] == 420000
    assert cmb["amplitude"] == Decimal("0.023800")
    assert cmb["circulating_market_cap"] == Decimal("880050000000.0000")
    assert cmb["limit_up"] == Decimal("46.2000")
    assert cmb["limit_down"] == Decimal("37.8000")
    assert cmb["volume_ratio"] == Decimal("1.35")

    sh = parsed["000001.SSE"]
    assert sh["bids"] == []
    assert sh["asks"] == []
    assert sh["bid_ask_ratio"] is None
    assert sh["amplitude"] == Decimal("0.015100")


def test_cls_and_em_ulist_market_breadth_fallback_and_last_valid_guard() -> None:
    """校验财联社与东财 ulist 全市场广度解析、cls->em_push2 自动降级及最近有效快照保底。"""
    from app.core.resilience import BreakerRegistry
    from app.plugins.providers import (
        MARKET_OVERVIEW_CACHE_KEY,
        AKShareProvider,
        IntradayCache,
        normalize_market_activity_cls,
        normalize_market_breadth_em_ulist,
    )

    cls_parsed = normalize_market_activity_cls(
        {
            "data": {
                "up_down_dis": {
                    "rise_num": 1907,
                    "flat_num": 178,
                    "fall_num": 3140,
                    "up_num": 53,
                    "down_num": 59,
                }
            }
        }
    )
    assert cls_parsed is not None
    assert cls_parsed["up_count"] == 1907
    assert cls_parsed["flat_count"] == 178
    assert cls_parsed["down_count"] == 3140
    assert cls_parsed["limit_up_count"] == 53
    assert cls_parsed["limit_down_count"] == 59

    em_parsed = normalize_market_breadth_em_ulist(
        {
            "data": {
                "diff": [
                    {"f12": "000001", "f104": 881, "f105": 1381, "f106": 93},
                    {"f12": "399001", "f104": 1043, "f105": 1804, "f106": 90},
                    {"f12": "899050", "f104": 123, "f105": 215, "f106": 22},
                ]
            }
        }
    )
    assert em_parsed is not None
    assert em_parsed["up_count"] == 2047
    assert em_parsed["down_count"] == 3400
    assert em_parsed["flat_count"] == 205

    class _MockAK:
        def stock_market_activity_legu(self):
            raise ValueError("No tables found")

        def stock_zh_a_hist_tx(self, symbol: str, **_kwargs):
            return [{"date": "2026-12-28", "amount": 500000000000}]

    mode = {"cls_fail": True, "em_fail": False}

    def _json_get(url: str) -> dict[str, object]:
        if "cls.cn" in url:
            if mode["cls_fail"]:
                raise TimeoutError("cls timeout")
            return {
                "data": {
                    "up_down_dis": {
                        "rise_num": 3000,
                        "flat_num": 100,
                        "fall_num": 2000,
                        "up_num": 66,
                        "down_num": 10,
                    }
                }
            }
        if mode["em_fail"]:
            raise TimeoutError("em timeout")
        return {
            "data": {
                "diff": [
                    {"f12": "000001", "f104": 1000, "f105": 500, "f106": 50},
                ]
            }
        }

    cache = IntradayCache(default_ttl_sec=60)
    breakers = BreakerRegistry(sleep_fn=lambda _s: None, apply_request_jitter=False)
    provider = AKShareProvider(
        breakers=breakers,
        cache=cache,
        akshare_module=_MockAK(),
        json_http_get=_json_get,
    )

    # 1. cls 失败自动降级到 em_push2 ulist
    snap1 = provider.fetch_market_overview_snapshot(use_cache=True)
    assert snap1["up_count"] == 1000
    assert snap1["down_count"] == 500
    assert snap1["breadth_stale"] is False
    assert snap1["breadth_unavailable"] is False

    # 2. 随后三源全部失败时，应复用最近 24h 有效快照保底并标注 breadth_stale=True，而非返回 0/0/0
    cache.invalidate(MARKET_OVERVIEW_CACHE_KEY)
    mode["em_fail"] = True
    snap2 = provider.fetch_market_overview_snapshot(use_cache=True)
    assert snap2["up_count"] == 1000
    assert snap2["down_count"] == 500
    assert snap2["breadth_stale"] is True
    assert snap2["breadth_unavailable"] is False


def test_etf_adj_factors_cumulative_dividend_diff_no_snowball() -> None:
    """回归：新浪 ETF 累计分红必须按日期升序差分，严禁把历史累计值当单次分红叠乘。"""
    from app.modules.market.kline_engine import DailyQuoteRecord
    from app.plugins.providers import compute_etf_adj_factors, derive_missing_daily_changes

    bars = [
        {"date": "2025-12-16", "close": "2.800"},
        {"date": "2025-12-17", "close": "2.720"},
        {"date": "2026-12-01", "close": "2.965"},
        {"date": "2026-12-02", "close": "2.909"},
    ]
    # 模拟 510050 新浪累计分红：前次累计 0.797，本次累计 0.849（当次真实派现仅 0.052）
    div_rows = [
        {"日期": "2025-12-17", "累计分红": "0.797"},
        {"日期": "2026-12-02", "累计分红": "0.849"},
    ]
    factors = compute_etf_adj_factors(bars, div_rows)
    f_prev = factors[date(2026, 12, 1)]
    f_curr = factors[date(2026, 12, 2)]
    # 2026-12-02 因子跳变比应精确为 2.965 / (2.965 - 0.052) ≈ 1.017851，而非 2.965 / 2.116 ≈ 1.4012
    ratio = f_curr / f_prev
    assert Decimal("1.017") < ratio < Decimal("1.019")

    records = derive_missing_daily_changes(
        [
            DailyQuoteRecord(
                trade_date=date(2026, 12, 1),
                close=Decimal("2.9650"),
                adj_factor=f_prev,
            ),
            DailyQuoteRecord(
                trade_date=date(2026, 12, 2),
                close=Decimal("2.9090"),
                adj_factor=f_curr,
            ),
        ]
    )
    # 真实除权昨收约 2.9130，当日涨跌幅约 -0.14%（而非错误的 +37.48%）
    assert records[1].pre_close == Decimal("2.9130")
    assert records[1].pct_change is not None
    assert abs(records[1].pct_change - Decimal("-0.001373")) < Decimal("0.0005")
