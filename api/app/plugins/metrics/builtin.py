"""内置金融指标插件实现（收益、风控、估值分位、目标价差与均线偏离）。"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.plugins.metrics.base import (
    MetricContext,
    MetricDefinition,
    MetricRegistry,
    MetricValueItem,
)

ALL_ASSET_TYPES: tuple[str, ...] = ("STOCK", "ETF", "INDEX")
STOCK_AND_INDEX: tuple[str, ...] = ("STOCK", "INDEX")
RATIO_QUANT = Decimal("0.000001")
PERCENTILE_QUANT = Decimal("0.0001")
ZERO = Decimal("0")
MIN_VALUATION_SAMPLES = 60


def _quantize_ratio(value: Decimal) -> Decimal:
    return value.quantize(RATIO_QUANT, rounding=ROUND_HALF_UP)


def _subtract_calendar_years(anchor: date, years: int) -> date:
    target_year = anchor.year - years
    try:
        return anchor.replace(year=target_year)
    except ValueError:
        return date(target_year, 2, 28)


def _make_trailing_return_fn(lookback_days: int) -> Callable[[MetricContext], MetricValueItem]:
    def _compute(ctx: MetricContext) -> MetricValueItem:
        """计算近 N 个交易日累计涨跌幅。"""
        bars = ctx.hfq_bars
        if len(bars) < lookback_days + 1:
            return MetricValueItem(value=None)
        base_close = bars[-1 - lookback_days].close
        latest_close = bars[-1].close
        if base_close <= ZERO:
            return MetricValueItem(value=None)
        return MetricValueItem(value=_quantize_ratio((latest_close - base_close) / base_close))

    _compute.__name__ = f"compute_ret_{lookback_days}d"
    _compute.__doc__ = (
        f"计算近 {lookback_days} 个交易日累计涨跌幅。\n\n"
        f"1. 口径：基于后复权日线 `(latest_close / close[-1-N]) - 1`，保留 6 位小数比值。\n"
        f"2. 边界：样本不足 {lookback_days + 1} 条或基期收盘价 <= 0 时返回 None。\n"
        "3. 适用类型：STOCK / ETF / INDEX。"
    )
    return _compute


def compute_ret_ytd(ctx: MetricContext) -> MetricValueItem:
    """计算年初至今（YTD）累计收益率。

    1. 口径：以后复权序列对比最新收盘价与上一自然年末收盘价 `(latest / prev_year_end) - 1`。
    2. 边界：缺失上一自然年基准收盘价或基准价 <= 0 时返回 None。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    bars = ctx.hfq_bars
    if not bars:
        return MetricValueItem(value=None)
    current_year = bars[-1].trade_date.year
    prev_year_bars = [b for b in bars if b.trade_date.year < current_year]
    if not prev_year_bars:
        return MetricValueItem(value=None)
    base_close = prev_year_bars[-1].close
    if base_close <= ZERO:
        return MetricValueItem(value=None)
    return MetricValueItem(value=_quantize_ratio((bars[-1].close - base_close) / base_close))


def compute_amplitude_1d(ctx: MetricContext) -> MetricValueItem:
    """计算最新交易日当日振幅（除权安全）。

    1. 口径：基于前复权序列 `(high - low) / prev_close`，缺失 `prev_close` 时回退前复权昨收。
    2. 边界：缺失最高/最低价或基准前收 <= 0 时返回 None；自动消除除权日昨日收盘未调整失真。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    bars = ctx.qfq_bars
    if not bars:
        return MetricValueItem(value=None)
    latest = bars[-1]
    if latest.high is None or latest.low is None:
        return MetricValueItem(value=None)
    base_close = latest.pre_close
    if (base_close is None or base_close <= ZERO) and len(bars) >= 2:
        base_close = bars[-2].close
    if base_close is None or base_close <= ZERO:
        return MetricValueItem(value=None)
    amp = (latest.high - latest.low) / base_close
    if amp < ZERO:
        amp = ZERO
    return MetricValueItem(value=_quantize_ratio(amp))


def compute_drawdown_52w_high(ctx: MetricContext) -> MetricValueItem:
    """计算当前价格相对近 52 周（250 个交易日）最高价的回撤幅度。

    1. 口径：基于前复权近 250 日窗口，`(close - high_52w) / high_52w`，恒 <= 0。
    2. 边界：窗口为空或期间最高价 <= 0 时返回 None。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    window = ctx.qfq_bars[-250:]
    if not window:
        return MetricValueItem(value=None)
    high_max = max((b.high if b.high is not None else b.close) for b in window)
    if high_max <= ZERO:
        return MetricValueItem(value=None)
    dd = (window[-1].close - high_max) / high_max
    if dd > ZERO:
        dd = ZERO
    return MetricValueItem(value=_quantize_ratio(dd))


def compute_pos_52w(ctx: MetricContext) -> MetricValueItem:
    """计算近 52 周（250 个交易日）价格所处相对分位位置。

    1. 口径：基于前复权近 250 日窗口，`(close - low_min) / (high_max - low_min)` 输出 [0, 1]。
    2. 边界：窗口不足 2 日或期间最高价等于最低价时返回 None。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    window = ctx.qfq_bars[-250:]
    if len(window) < 2:
        return MetricValueItem(value=None)
    high_max = max((b.high if b.high is not None else b.close) for b in window)
    low_min = min((b.low if b.low is not None else b.close) for b in window)
    span = high_max - low_min
    if span <= ZERO:
        return MetricValueItem(value=None)
    ratio = (window[-1].close - low_min) / span
    return MetricValueItem(value=ratio.quantize(PERCENTILE_QUANT, rounding=ROUND_HALF_UP))


def compute_mdd_1y(ctx: MetricContext) -> MetricValueItem:
    """计算近 1 年（250 个交易日）滚动最大回撤。

    1. 口径：基于后复权近 250 日收盘价计算 `min((close_t - peak_t) / peak_t)`，返回非正比值。
    2. 边界：样本不足 2 日或初始峰值为 0 时返回 None。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    window = ctx.hfq_bars[-250:]
    if len(window) < 2:
        return MetricValueItem(value=None)
    peak = window[0].close
    if peak <= ZERO:
        return MetricValueItem(value=None)
    max_dd = ZERO
    for bar in window:
        if bar.close > peak:
            peak = bar.close
        if peak > ZERO:
            dd = (bar.close - peak) / peak
            if dd < max_dd:
                max_dd = dd
    return MetricValueItem(value=_quantize_ratio(max_dd))


def _resolve_valuation_zone(
    percentile: Decimal,
    *,
    reverse_for_yield: bool,
) -> str:
    if reverse_for_yield:
        if percentile > Decimal("0.80"):
            return "HIGH_YIELD"
        if percentile >= Decimal("0.20"):
            return "FAIR"
        return "LOW_YIELD"
    if percentile < Decimal("0.20"):
        return "UNDERVALUED"
    if percentile <= Decimal("0.80"):
        return "FAIR"
    return "OVERVALUED"


def make_valuation_percentile_metric(
    field: Literal["pe_ttm", "pb", "ps_ttm", "dividend_yield"],
    window_years: Literal[3, 5, 10] | None,
    *,
    metric_id: str,
    name: str,
    default_visible: bool = False,
) -> MetricDefinition:
    """生成参数化的多窗口历史估值分位指标定义。"""
    window_days = (window_years * 252) if window_years is not None else 2520
    reverse_zone = field == "dividend_yield"

    def _compute(ctx: MetricContext) -> MetricValueItem:
        """计算指定估值字段在回望窗口内的经验分布历史分位及估值区间。"""
        bars = ctx.quotes_asc
        if not bars:
            return MetricValueItem(value=None)
        latest_bar = bars[-1]
        latest_val: Decimal | None = getattr(latest_bar, field, None)
        if latest_val is None or latest_val <= ZERO:
            return MetricValueItem(value=None)

        if window_years is not None:
            cutoff = _subtract_calendar_years(latest_bar.trade_date, window_years)
            scoped = [b for b in bars if b.trade_date >= cutoff]
        else:
            scoped = list(bars)

        valid_values: list[Decimal] = []
        for bar in scoped:
            val: Decimal | None = getattr(bar, field, None)
            if val is not None and val > ZERO:
                valid_values.append(val)

        if len(valid_values) < MIN_VALUATION_SAMPLES:
            return MetricValueItem(value=None)

        le_count = sum(1 for v in valid_values if v <= latest_val)
        pct = (Decimal(le_count) / Decimal(len(valid_values))).quantize(
            PERCENTILE_QUANT, rounding=ROUND_HALF_UP
        )
        zone = _resolve_valuation_zone(pct, reverse_for_yield=reverse_zone)
        return MetricValueItem(value=pct, zone=zone)

    _compute.__name__ = f"compute_{metric_id}"
    _compute.__doc__ = (
        f"计算 {field} 在指定回望窗口内的经验分布历史分位及估值区间。\n\n"
        "1. 口径：剔除 None 与 <= 0 畸变样本后统计 count(v <= latest) / N 并划分三档红绿灯。\n"
        f"2. 边界：窗口内有效样本 < 60 条，或最新一日 {field} 为空/非正值时返回 None。\n"
        "3. 适用类型：STOCK / INDEX（不适用于 ETF）。"
    )
    return MetricDefinition(
        id=metric_id,
        name=name,
        category="VALUATION",
        value_type="PERCENTILE",
        params={"field": field, "window": f"{window_years}Y" if window_years else "ALL"},
        required_days=window_days,
        applicable_types=STOCK_AND_INDEX,
        compute=_compute,
        alertable=True,
        default_visible=default_visible,
    )


def compute_buy_gap_pct(ctx: MetricContext) -> MetricValueItem:
    """计算最新未复权收盘价相对买入目标价的偏离幅度。

    1. 口径：`(latest_raw_close - target_buy_price) / target_buy_price`，<= 0 表示已跌入买点。
    2. 边界：未设置目标买入价、目标价 <= 0 或缺少日线行情时返回 None。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    latest = ctx.latest_raw
    target = ctx.target_buy_price
    if latest is None or target is None or target <= ZERO:
        return MetricValueItem(value=None)
    return MetricValueItem(value=_quantize_ratio((latest.close - target) / target))


def compute_sell_gap_pct(ctx: MetricContext) -> MetricValueItem:
    """计算最新未复权收盘价相对卖出目标价的偏离幅度。

    1. 口径：`(latest_raw_close - target_sell_price) / target_sell_price`，>= 0 表示触及卖点。
    2. 边界：未设置目标卖出价、目标价 <= 0 或缺少日线行情时返回 None。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    latest = ctx.latest_raw
    target = ctx.target_sell_price
    if latest is None or target is None or target <= ZERO:
        return MetricValueItem(value=None)
    return MetricValueItem(value=_quantize_ratio((latest.close - target) / target))


def compute_ma20_bias(ctx: MetricContext) -> MetricValueItem:
    """计算最新收盘价相对 20 日简单移动平均线（MA20）的乖离率。

    1. 口径：基于前复权最近 20 个交易日收盘价均值 `ma20`，输出 `(close_latest - ma20) / ma20`。
    2. 边界：样本不足 20 个交易日或 `ma20 <= 0` 时返回 None。
    3. 适用类型：STOCK / ETF / INDEX。
    """
    window = ctx.qfq_bars[-20:]
    if len(window) < 20:
        return MetricValueItem(value=None)
    ma20 = sum((b.close for b in window), ZERO) / Decimal(20)
    if ma20 <= ZERO:
        return MetricValueItem(value=None)
    return MetricValueItem(value=_quantize_ratio((window[-1].close - ma20) / ma20))


def build_builtin_metric_definitions() -> list[MetricDefinition]:
    """构建默认内置指标插件清单。"""
    return [
        MetricDefinition(
            id="ret_5d",
            name="5日涨跌幅",
            category="RETURN",
            value_type="PERCENT",
            required_days=6,
            applicable_types=ALL_ASSET_TYPES,
            compute=_make_trailing_return_fn(5),
            default_visible=True,
        ),
        MetricDefinition(
            id="ret_20d",
            name="20日涨跌幅",
            category="RETURN",
            value_type="PERCENT",
            required_days=21,
            applicable_types=ALL_ASSET_TYPES,
            compute=_make_trailing_return_fn(20),
            default_visible=True,
        ),
        MetricDefinition(
            id="ret_60d",
            name="60日涨跌幅",
            category="RETURN",
            value_type="PERCENT",
            required_days=61,
            applicable_types=ALL_ASSET_TYPES,
            compute=_make_trailing_return_fn(60),
        ),
        MetricDefinition(
            id="ret_ytd",
            name="年初至今涨幅",
            category="RETURN",
            value_type="PERCENT",
            required_days=260,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_ret_ytd,
            default_visible=True,
        ),
        MetricDefinition(
            id="ret_1y",
            name="近1年涨跌幅",
            category="RETURN",
            value_type="PERCENT",
            required_days=251,
            applicable_types=ALL_ASSET_TYPES,
            compute=_make_trailing_return_fn(250),
        ),
        MetricDefinition(
            id="pos_52w",
            name="52周价位分位",
            category="RISK",
            value_type="PERCENTILE",
            required_days=250,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_pos_52w,
            default_visible=True,
        ),
        MetricDefinition(
            id="amplitude_1d",
            name="当日振幅",
            category="TECHNICAL",
            value_type="PERCENT",
            required_days=2,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_amplitude_1d,
            default_visible=False,
        ),
        MetricDefinition(
            id="drawdown_52w_high",
            name="距52周高点回撤",
            category="RISK",
            value_type="PERCENT",
            required_days=250,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_drawdown_52w_high,
            default_visible=False,
        ),
        MetricDefinition(
            id="mdd_1y",
            name="近1年最大回撤",
            category="RISK",
            value_type="PERCENT",
            required_days=250,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_mdd_1y,
            default_visible=True,
        ),
        make_valuation_percentile_metric(
            "pe_ttm", 3, metric_id="pe_ttm_pct_3y", name="PE(TTM) 3年分位"
        ),
        make_valuation_percentile_metric(
            "pe_ttm",
            5,
            metric_id="pe_ttm_pct_5y",
            name="PE(TTM) 5年分位",
            default_visible=True,
        ),
        make_valuation_percentile_metric(
            "pe_ttm", 10, metric_id="pe_ttm_pct_10y", name="PE(TTM) 10年分位"
        ),
        make_valuation_percentile_metric(
            "pe_ttm", None, metric_id="pe_ttm_pct_all", name="PE(TTM) 历史全量分位"
        ),
        make_valuation_percentile_metric(
            "pb", 5, metric_id="pb_pct_5y", name="PB 5年分位", default_visible=True
        ),
        make_valuation_percentile_metric("pb", 10, metric_id="pb_pct_10y", name="PB 10年分位"),
        make_valuation_percentile_metric(
            "dividend_yield", 5, metric_id="dividend_yield_pct_5y", name="股息率 5年分位"
        ),
        MetricDefinition(
            id="buy_gap_pct",
            name="距目标买价幅度",
            category="TARGET",
            value_type="PERCENT",
            required_days=1,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_buy_gap_pct,
            alertable=False,
        ),
        MetricDefinition(
            id="sell_gap_pct",
            name="距目标卖价幅度",
            category="TARGET",
            value_type="PERCENT",
            required_days=1,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_sell_gap_pct,
            alertable=False,
        ),
        MetricDefinition(
            id="ma20_bias",
            name="MA20 乖离率",
            category="TECHNICAL",
            value_type="PERCENT",
            required_days=20,
            applicable_types=ALL_ASSET_TYPES,
            compute=compute_ma20_bias,
        ),
    ]


def register_builtin_metrics(registry: MetricRegistry) -> MetricRegistry:
    """将全量内置指标插件批量注册到目标注册表实例。"""
    for definition in build_builtin_metric_definitions():
        registry.register(definition)
    return registry


metric_registry = register_builtin_metrics(MetricRegistry())
