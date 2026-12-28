"""复权算法、多周期重采样、可插拔 MetricRegistry 与预警引擎离线单元测试。"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.modules.market.kline_engine import (
    DailyQuoteRecord,
    adjust_daily_quotes,
    resample_kline_bars,
)
from app.plugins.metrics import (
    AlertEvaluator,
    AlertRuleConfig,
    MetricContext,
    MetricDefinition,
    MetricRegistry,
    MetricValueItem,
    metric_registry,
)


def _generate_daily_series(
    days: int,
    *,
    start_date: date = date(2024, 1, 2),
    base_close: Decimal = Decimal("100.00"),
) -> list[DailyQuoteRecord]:
    bars: list[DailyQuoteRecord] = []
    cur_date = start_date
    for i in range(days):
        while cur_date.weekday() >= 5:
            cur_date += timedelta(days=1)
        close = (base_close + Decimal(i) * Decimal("0.50")).quantize(Decimal("0.0001"))
        bars.append(
            DailyQuoteRecord(
                trade_date=cur_date,
                open=(close - Decimal("0.40")).quantize(Decimal("0.0001")),
                high=(close + Decimal("0.80")).quantize(Decimal("0.0001")),
                low=(close - Decimal("0.90")).quantize(Decimal("0.0001")),
                close=close,
                volume=Decimal("10000"),
                amount=close * Decimal("10000"),
                adj_factor=Decimal("1.000000") if i < days // 2 else Decimal("2.000000"),
                pe_ttm=Decimal("10.0") + Decimal(i) * Decimal("0.1"),
                pb=Decimal("1.2") + Decimal(i) * Decimal("0.01"),
                dividend_yield=Decimal("0.02") + Decimal(i) * Decimal("0.0001"),
            )
        )
        cur_date += timedelta(days=1)
    return bars


def test_geometric_adjustment_global_anchor_and_resample_continuity() -> None:
    """验证等比前后复权全局锚定不变性与 1W 先复权再聚合平滑度。"""
    quotes = [
        DailyQuoteRecord(
            trade_date=date(2026, 3, 2),
            open=Decimal("20.00"),
            high=Decimal("21.00"),
            low=Decimal("19.50"),
            close=Decimal("20.00"),
            volume=Decimal("1000"),
            amount=Decimal("20000"),
            adj_factor=Decimal("1.000000"),
            pe_ttm=Decimal("15.20"),
        ),
        DailyQuoteRecord(
            trade_date=date(2026, 3, 3),
            open=Decimal("20.00"),
            high=Decimal("20.40"),
            low=Decimal("19.80"),
            close=Decimal("20.00"),
            volume=Decimal("1200"),
            amount=Decimal("24000"),
            adj_factor=Decimal("1.000000"),
            pe_ttm=Decimal("15.20"),
        ),
        DailyQuoteRecord(
            trade_date=date(2026, 3, 4),
            open=Decimal("10.00"),
            high=Decimal("10.50"),
            low=Decimal("9.90"),
            close=Decimal("10.50"),
            volume=Decimal("2400"),
            amount=Decimal("24600"),
            adj_factor=Decimal("2.000000"),
            pe_ttm=Decimal("15.96"),
        ),
    ]

    qfq_full = adjust_daily_quotes(quotes, "qfq")
    assert qfq_full[0].close == Decimal("10.0000")
    assert qfq_full[1].close == Decimal("10.0000")
    assert qfq_full[2].close == Decimal("10.5000")

    qfq_sliced_with_global_anchor = adjust_daily_quotes(
        quotes[:2], "qfq", anchor_adj_factor=Decimal("2.000000")
    )
    assert qfq_sliced_with_global_anchor[0].close == Decimal("10.0000")

    hfq = adjust_daily_quotes(quotes, "hfq")
    assert hfq[0].close == Decimal("20.0000")
    assert hfq[2].close == Decimal("21.0000")

    none_bars = adjust_daily_quotes(quotes, "none")
    assert none_bars[2].close == Decimal("10.50")

    weekly = resample_kline_bars(qfq_full, "1W", include_valuation=True)
    assert len(weekly) == 1
    assert weekly[0].open == Decimal("10.0000")
    assert weekly[0].high == Decimal("10.5000")
    assert weekly[0].low == Decimal("9.7500")
    assert weekly[0].close == Decimal("10.5000")
    assert weekly[0].volume == Decimal("4600")
    assert weekly[0].pe_ttm == Decimal("15.96")


def test_builtin_metrics_accuracy_and_boundary_guards() -> None:
    """覆盖收益、回撤、分位红绿灯、目标价差及不足样本空值兜底逻辑。"""
    series = _generate_daily_series(120)
    latest_raw_close = series[-1].close
    ctx = MetricContext(
        asset_id="600519.SSE",
        asset_type="STOCK",
        quotes_asc=series,
        target_buy_price=latest_raw_close + Decimal("2.00"),
        target_sell_price=latest_raw_close - Decimal("2.00"),
    )

    computed = metric_registry.compute_metrics(
        ctx,
        [
            "ret_5d",
            "ret_20d",
            "ret_1y",
            "pos_52w",
            "mdd_1y",
            "pe_ttm_pct_5y",
            "dividend_yield_pct_5y",
            "buy_gap_pct",
            "sell_gap_pct",
            "ma20_bias",
        ],
    )

    assert computed["ret_5d"].value is not None and computed["ret_5d"].value > Decimal("0")
    assert computed["ret_20d"].value is not None
    assert computed["ret_1y"].value is None
    assert computed["pos_52w"].value is not None
    assert Decimal("0") <= computed["pos_52w"].value <= Decimal("1")
    assert computed["mdd_1y"].value is not None and computed["mdd_1y"].value <= Decimal("0")

    assert computed["pe_ttm_pct_5y"].value == Decimal("1.0000")
    assert computed["pe_ttm_pct_5y"].zone == "OVERVALUED"
    assert computed["dividend_yield_pct_5y"].value == Decimal("1.0000")
    assert computed["dividend_yield_pct_5y"].zone == "HIGH_YIELD"

    assert computed["buy_gap_pct"].value is not None and computed["buy_gap_pct"].value < Decimal(
        "0"
    )
    assert computed["sell_gap_pct"].value is not None and computed["sell_gap_pct"].value > Decimal(
        "0"
    )
    assert computed["ma20_bias"].value is not None

    etf_ctx = MetricContext(asset_id="510300.SSE", asset_type="ETF", quotes_asc=series[:30])
    etf_metrics = metric_registry.compute_metrics(etf_ctx, ["pe_ttm_pct_5y", "ret_5d"])
    assert etf_metrics["pe_ttm_pct_5y"].value is None
    assert etf_metrics["ret_5d"].value is not None


def test_valuation_percentile_minimum_samples_and_non_positive_filter() -> None:
    """估值分位在剔除 <= 0 后不足 60 条样本必须返回 None。"""
    sparse = [
        DailyQuoteRecord(
            trade_date=date(2025, 1, 1) + timedelta(days=i),
            close=Decimal("10.00"),
            pe_ttm=Decimal("-5.0") if i < 40 else Decimal("12.0"),
        )
        for i in range(80)
    ]
    ctx = MetricContext(asset_id="000001.SZSE", asset_type="STOCK", quotes_asc=sparse)
    out = metric_registry.compute_metrics(ctx, ["pe_ttm_pct_5y"])
    assert out["pe_ttm_pct_5y"].value is None
    assert out["pe_ttm_pct_5y"].zone is None


def test_valuation_zone_thresholds_aligned_to_20_and_80() -> None:
    """估值红绿灯阈值须严格对齐 0.20 / 0.80 边界契约。"""
    from app.plugins.metrics.builtin import _resolve_valuation_zone

    assert _resolve_valuation_zone(Decimal("0.15"), reverse_for_yield=False) == "UNDERVALUED"
    assert _resolve_valuation_zone(Decimal("0.20"), reverse_for_yield=False) == "FAIR"
    assert _resolve_valuation_zone(Decimal("0.71"), reverse_for_yield=False) == "FAIR"
    assert _resolve_valuation_zone(Decimal("0.80"), reverse_for_yield=False) == "FAIR"
    assert _resolve_valuation_zone(Decimal("0.85"), reverse_for_yield=False) == "OVERVALUED"

    assert _resolve_valuation_zone(Decimal("0.19"), reverse_for_yield=True) == "LOW_YIELD"
    assert _resolve_valuation_zone(Decimal("0.20"), reverse_for_yield=True) == "FAIR"
    assert _resolve_valuation_zone(Decimal("0.80"), reverse_for_yield=True) == "FAIR"
    assert _resolve_valuation_zone(Decimal("0.81"), reverse_for_yield=True) == "HIGH_YIELD"


def test_metric_registry_plugin_lifecycle_and_alert_evaluator() -> None:
    """验证指标动态增删注册、ETF 目录过滤及目标价+动态规则双通道预警评估。"""
    reg = MetricRegistry()
    custom = MetricDefinition(
        id="custom_spread",
        name="自定义振幅",
        category="TECHNICAL",
        value_type="NUMBER",
        required_days=30,
        applicable_types=("STOCK",),
        compute=lambda c: MetricValueItem(value=c.latest_raw.close if c.latest_raw else None),
    )
    reg.register(custom)
    assert reg.max_required_days(["custom_spread"]) == 30
    assert len(reg.list_catalog(asset_type="ETF")) == 0
    assert len(reg.list_catalog(asset_type="STOCK")) == 1

    with pytest.raises(ValueError):
        reg.register(custom, replace=False)

    series = _generate_daily_series(70)
    latest_close = series[-1].close
    ctx = MetricContext(
        asset_id="600519.SSE",
        asset_type="STOCK",
        quotes_asc=series,
        target_buy_price=latest_close + Decimal("1.00"),
        target_sell_price=latest_close,
    )

    rules = [
        AlertRuleConfig(
            rule_id=101,
            metric="custom_spread",
            operator="gte",
            threshold=latest_close,
            enabled=True,
        ),
        AlertRuleConfig(
            rule_id=102,
            metric="custom_spread",
            operator="lt",
            threshold=Decimal("99999"),
            enabled=False,
        ),
    ]
    alerts = AlertEvaluator.evaluate(ctx, rules, registry=reg)
    assert len(alerts) == 3
    assert alerts[0].source == "TARGET_PRICE"
    assert alerts[0].metric == "target_buy_price"
    assert alerts[1].metric == "target_sell_price"
    assert alerts[2].source == "METRIC_RULE"
    assert alerts[2].rule_id == 101

    assert reg.unregister("custom_spread") is True
    assert reg.unregister("custom_spread") is False


def test_amplitude_1d_and_drawdown_52w_high_metrics() -> None:
    """校验当日振幅与距 52 周高点回撤两个内置算子的计算口径与边界。"""
    quotes = [
        DailyQuoteRecord(
            trade_date=date(2026, 1, 2),
            open=Decimal("100"),
            high=Decimal("120"),
            low=Decimal("98"),
            close=Decimal("110"),
            pre_close=Decimal("100"),
            adj_factor=Decimal("1"),
        ),
        DailyQuoteRecord(
            trade_date=date(2026, 1, 3),
            open=Decimal("108"),
            high=Decimal("115"),
            low=Decimal("104"),
            close=Decimal("108"),
            pre_close=Decimal("110"),
            adj_factor=Decimal("1"),
        ),
    ]
    ctx = MetricContext(asset_id="600519.SSE", asset_type="STOCK", quotes_asc=quotes)
    results = metric_registry.compute_metrics(ctx, ["amplitude_1d", "drawdown_52w_high"])
    # (115 - 104) / 110 = 0.100000
    assert results["amplitude_1d"].value == Decimal("0.100000")
    # (108 - 120) / 120 = -0.100000
    assert results["drawdown_52w_high"].value == Decimal("-0.100000")


def test_ex_dividend_day_virtual_spot_and_amplitude_1d() -> None:
    """回归：除权日盘中虚拟行优先用交易所除权昨收、推导临时复权因子，且振幅除权安全。"""
    from app.modules.market.helpers import synthesize_virtual_today_from_spot
    from app.modules.market.models import DailyQuote

    prev_db = DailyQuote(
        asset_id="600519.SSE",
        trade_date=date(2026, 6, 1),
        open=Decimal("20.0000"),
        high=Decimal("20.2000"),
        low=Decimal("19.8000"),
        close=Decimal("20.0000"),
        adj_factor=Decimal("1.000000"),
        pe_ttm=Decimal("20.0000"),
        total_market_cap=Decimal("100000000000.0000"),
    )
    # 10 送 10 除权日盘中：交易所昨收调至 10.00，现价 10.50（真实涨 +5%）
    synthesized = synthesize_virtual_today_from_spot(
        {
            "trade_date": "2026-06-02",
            "timestamp": "2026-06-02 10:30:00",
            "open": Decimal("10.1000"),
            "high": Decimal("10.6000"),
            "low": Decimal("10.0000"),
            "close": Decimal("10.5000"),
            "prev_close": Decimal("10.0000"),
        },
        prev_db,
    )
    assert synthesized is not None
    rec, _ts = synthesized
    assert rec.pre_close == Decimal("10.0000")
    assert rec.pct_change == Decimal("0.050000")
    assert rec.adj_factor == Decimal("2.000000")
    # 盘中 PE/市值应按 +5% 缩放（21.00），绝非腰斩
    assert rec.pe_ttm == Decimal("21.0000")

    # 即使当日缺失 pre_close，当日振幅也应以除权后前收 10.00 为分母：(10.6-10.0)/10.0 = 6%
    quotes = [
        DailyQuoteRecord(
            trade_date=date(2026, 6, 1),
            close=Decimal("20.0000"),
            adj_factor=Decimal("1.000000"),
        ),
        DailyQuoteRecord(
            trade_date=date(2026, 6, 2),
            high=Decimal("10.6000"),
            low=Decimal("10.0000"),
            close=Decimal("10.5000"),
            pre_close=None,
            adj_factor=Decimal("2.000000"),
        ),
    ]
    ctx = MetricContext(asset_id="600519.SSE", asset_type="STOCK", quotes_asc=quotes)
    amp = metric_registry.compute_metrics(ctx, ["amplitude_1d"])["amplitude_1d"].value
    assert amp == Decimal("0.060000")
