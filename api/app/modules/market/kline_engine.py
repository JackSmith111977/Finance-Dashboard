"""K 线等比前/后复权引擎与 1D/1W/1M 先复权再重采样聚合器。"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

PRICE_QUANT = Decimal("0.0001")
PCT_QUANT = Decimal("0.000001")
ONE = Decimal("1")
ZERO = Decimal("0")

AdjustMode = Literal["qfq", "hfq", "none"]
KlinePeriod = Literal["1D", "1W", "1M"]


@dataclass(frozen=True, slots=True)
class DailyQuoteRecord:
    """日线行情标准内存数据载体（全量 Decimal 定点数表达）。"""

    trade_date: date
    close: Decimal
    open: Decimal | None = None
    high: Decimal | None = None
    low: Decimal | None = None
    pre_close: Decimal | None = None
    volume: Decimal | None = None
    amount: Decimal | None = None
    turnover_rate: Decimal | None = None
    pct_change: Decimal | None = None
    adj_factor: Decimal = Decimal("1.000000")
    pe_ttm: Decimal | None = None
    pb: Decimal | None = None
    ps_ttm: Decimal | None = None
    dividend_yield: Decimal | None = None
    total_mv: Decimal | None = None


@dataclass(frozen=True, slots=True)
class KlineBarDTO:
    """复权及多周期重采样后的标准 K 线输出结构。"""

    trade_date: date
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    pre_close: Decimal | None = None
    volume: Decimal | None = None
    amount: Decimal | None = None
    pct_change: Decimal | None = None
    turnover_rate: Decimal | None = None
    pe_ttm: Decimal | None = None
    pb: Decimal | None = None
    ps_ttm: Decimal | None = None
    dividend_yield: Decimal | None = None
    total_mv: Decimal | None = None


def _quantize_price(value: Decimal | None, factor: Decimal) -> Decimal | None:
    if value is None:
        return None
    return (value * factor).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)


def adjust_daily_quotes(
    quotes: Sequence[DailyQuoteRecord],
    adjust: AdjustMode,
    *,
    anchor_adj_factor: Decimal | None = None,
) -> list[DailyQuoteRecord]:
    """对按交易日升序排列的日线序列执行等比前复权、后复权或原始不复权转换。

    关键不变量：前复权锚定因子应取标的全局最新交易日因子（而非局部切片末日），
    以防止窗口滑动时历史视觉价格发生系统性漂移。
    """
    if not quotes:
        return []

    ordered = sorted(quotes, key=lambda q: q.trade_date)
    if adjust == "none":
        return list(ordered)

    anchor = anchor_adj_factor if anchor_adj_factor is not None else ordered[-1].adj_factor
    if adjust == "qfq" and anchor <= ZERO:
        raise ValueError("前复权全局锚定因子必须大于 0")

    adjusted: list[DailyQuoteRecord] = []
    for row in ordered:
        scale = (row.adj_factor / anchor) if adjust == "qfq" else row.adj_factor
        adjusted.append(
            replace(
                row,
                open=_quantize_price(row.open, scale),
                high=_quantize_price(row.high, scale),
                low=_quantize_price(row.low, scale),
                close=(row.close * scale).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                pre_close=_quantize_price(row.pre_close, scale),
            )
        )
    return adjusted


def _sum_optional_decimals(values: Sequence[Decimal | None]) -> Decimal | None:
    present = [v for v in values if v is not None]
    if not present:
        return None
    return sum(present, ZERO)


def _compute_period_pct(close: Decimal, pre_close: Decimal | None) -> Decimal | None:
    if pre_close is None or pre_close <= ZERO:
        return None
    return ((close - pre_close) / pre_close).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)


def _period_key(trade_date: date, period: KlinePeriod) -> tuple[int, int]:
    if period == "1W":
        iso = trade_date.isocalendar()
        return (iso.year, iso.week)
    return (trade_date.year, trade_date.month)


def resample_kline_bars(
    adjusted_daily_bars: Sequence[DailyQuoteRecord],
    period: KlinePeriod,
    *,
    include_valuation: bool = False,
) -> list[KlineBarDTO]:
    """基于已完成复权的日线序列执行 1D/1W/1M 聚合输出。"""
    if not adjusted_daily_bars:
        return []

    ordered = sorted(adjusted_daily_bars, key=lambda q: q.trade_date)
    if period == "1D":
        bars_1d: list[KlineBarDTO] = []
        prev_close: Decimal | None = None
        for row in ordered:
            open_px = row.open if row.open is not None else row.close
            high_px = row.high if row.high is not None else row.close
            low_px = row.low if row.low is not None else row.close
            ref_pre = row.pre_close if row.pre_close is not None else prev_close
            pct = (
                row.pct_change
                if row.pct_change is not None
                else _compute_period_pct(row.close, ref_pre)
            )
            bars_1d.append(
                KlineBarDTO(
                    trade_date=row.trade_date,
                    open=open_px,
                    high=high_px,
                    low=low_px,
                    close=row.close,
                    pre_close=ref_pre,
                    volume=row.volume,
                    amount=row.amount,
                    pct_change=pct,
                    turnover_rate=row.turnover_rate,
                    pe_ttm=row.pe_ttm if include_valuation else None,
                    pb=row.pb if include_valuation else None,
                    ps_ttm=row.ps_ttm if include_valuation else None,
                    dividend_yield=row.dividend_yield if include_valuation else None,
                    total_mv=row.total_mv if include_valuation else None,
                )
            )
            prev_close = row.close
        return bars_1d

    buckets: list[list[DailyQuoteRecord]] = []
    current_key: tuple[int, int] | None = None
    for row in ordered:
        key = _period_key(row.trade_date, period)
        if key != current_key:
            buckets.append([row])
            current_key = key
        else:
            buckets[-1].append(row)

    result: list[KlineBarDTO] = []
    prev_bucket_close: Decimal | None = None
    for bucket in buckets:
        first_row = bucket[0]
        last_row = bucket[-1]
        open_px = first_row.open if first_row.open is not None else first_row.close
        high_px = max((r.high if r.high is not None else r.close) for r in bucket)
        low_px = min((r.low if r.low is not None else r.close) for r in bucket)
        close_px = last_row.close
        ref_pre = prev_bucket_close if prev_bucket_close is not None else first_row.pre_close

        result.append(
            KlineBarDTO(
                trade_date=last_row.trade_date,
                open=open_px,
                high=high_px,
                low=low_px,
                close=close_px,
                pre_close=ref_pre,
                volume=_sum_optional_decimals([r.volume for r in bucket]),
                amount=_sum_optional_decimals([r.amount for r in bucket]),
                pct_change=_compute_period_pct(close_px, ref_pre),
                turnover_rate=_sum_optional_decimals([r.turnover_rate for r in bucket]),
                pe_ttm=last_row.pe_ttm if include_valuation else None,
                pb=last_row.pb if include_valuation else None,
                ps_ttm=last_row.ps_ttm if include_valuation else None,
                dividend_yield=last_row.dividend_yield if include_valuation else None,
                total_mv=last_row.total_mv if include_valuation else None,
            )
        )
        prev_bucket_close = close_px

    return result
