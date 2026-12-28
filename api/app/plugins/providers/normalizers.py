"""AKShare 多通道行情数据清洗、交易所识别、因子归并与分时均价计算。"""

from __future__ import annotations

import importlib
import math
from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Literal

from app.modules.market.kline_engine import DailyQuoteRecord

PRICE_QUANT = Decimal("0.0001")
ADJ_QUANT = Decimal("0.000001")
PCT_QUANT = Decimal("0.000001")
HUNDRED = Decimal("100")
ONE = Decimal("1.000000")
ZERO = Decimal("0")
SENTINEL_1900 = date(1900, 1, 1)


def to_decimal(value: Any) -> Decimal | None:
    """将上游混杂类型安全转换为 Decimal，过滤 NaN、None 与占位符。"""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return None if value.is_nan() or value.is_infinite() else value
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        return Decimal(str(value))
    if isinstance(value, int):
        return Decimal(value)

    text = str(value).strip()
    if not text or text in {"-", "--", "nan", "NaN", "None", "null", "NULL"}:
        return None
    if text.endswith("%"):
        text = text[:-1].strip()
    try:
        dec = Decimal(text)
    except InvalidOperation:
        return None
    if dec.is_nan() or dec.is_infinite():
        return None
    return dec


def parse_trade_date(value: Any) -> date | None:
    """将 date、datetime 或 YYYY-MM-DD 字符串解析为标准 date。"""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    head = text[:10]
    try:
        return date.fromisoformat(head)
    except ValueError:
        return None


def derive_cn_exchange(
    symbol: str,
    asset_type: Literal["STOCK", "ETF", "INDEX"] = "STOCK",
) -> tuple[str, str]:
    """根据代码规范推导新浪前缀代码（如 sh600519）与交易所标识（SSE/SZSE/BSE）。"""
    raw = symbol.strip().lower()
    if "." in raw:
        left, right = raw.split(".", 1)
        upper_ex = right.upper()
        if upper_ex in {"SSE", "SH"}:
            return (f"sh{left}", "SSE")
        if upper_ex in {"SZSE", "SZ"}:
            return (f"sz{left}", "SZSE")
        if upper_ex in {"BSE", "BJ"}:
            return (f"bj{left}", "BSE")

    for prefix, exchange in (("sh", "SSE"), ("sz", "SZSE"), ("bj", "BSE")):
        if raw.startswith(prefix) and raw[len(prefix) :].isdigit():
            return (raw, exchange)

    code = raw.zfill(6) if raw.isdigit() else raw
    if asset_type == "ETF":
        if code.startswith("5"):
            return (f"sh{code}", "SSE")
        return (f"sz{code}", "SZSE")

    if asset_type == "INDEX":
        if code.startswith("399"):
            return (f"sz{code}", "SZSE")
        return (f"sh{code}", "SSE")

    if code.startswith("6"):
        return (f"sh{code}", "SSE")
    if code.startswith(("4", "8", "920")):
        return (f"bj{code}", "BSE")
    return (f"sz{code}", "SZSE")


def to_asset_id(symbol: str, asset_type: Literal["STOCK", "ETF", "INDEX"] = "STOCK") -> str:
    """将原始证券代码规范化为 `CODE.EXCHANGE` 主键格式。"""
    sina_symbol, exchange = derive_cn_exchange(symbol, asset_type)
    bare_code = sina_symbol[2:] if sina_symbol[:2] in {"sh", "sz", "bj"} else sina_symbol
    return f"{bare_code}.{exchange}"


def _pick_first(row: Mapping[str, Any], keys: Sequence[str]) -> Any:
    for key in keys:
        if key in row and row[key] is not None:
            return row[key]
    return None


def normalize_sina_hfq_factors(rows: Sequence[Mapping[str, Any]]) -> list[tuple[date, Decimal]]:
    """清洗 Sina 后复权因子序列：过滤 1900-01-01 哨兵行并保证单调不降前向填充。"""
    parsed: dict[date, Decimal] = {}
    for row in rows:
        dt = parse_trade_date(_pick_first(row, ("date", "trade_date", "日期")))
        if dt is None or dt == SENTINEL_1900:
            continue
        factor = to_decimal(_pick_first(row, ("hfq_factor", "factor", "adj_factor", "后复权因子")))
        if factor is None or factor <= ZERO:
            continue
        parsed[dt] = factor.quantize(ADJ_QUANT, rounding=ROUND_HALF_UP)

    ordered: list[tuple[date, Decimal]] = []
    last_factor: Decimal | None = None
    for dt in sorted(parsed.keys()):
        factor = parsed[dt]
        if last_factor is not None and factor < last_factor:
            factor = last_factor
        last_factor = factor
        ordered.append((dt, factor))
    return ordered


def align_adj_factors(
    trade_dates: Sequence[date],
    factor_points: Sequence[tuple[date, Decimal]],
    *,
    initial_factor: Decimal = ONE,
) -> dict[date, Decimal]:
    """将阶梯型后复权因子按交易日历前向填充对齐到每日行情。"""
    sorted_dates = sorted(set(trade_dates))
    sorted_factors = sorted(factor_points, key=lambda item: item[0])
    aligned: dict[date, Decimal] = {}

    current_factor = initial_factor
    idx = 0
    for dt in sorted_dates:
        while idx < len(sorted_factors) and sorted_factors[idx][0] <= dt:
            current_factor = sorted_factors[idx][1]
            idx += 1
        aligned[dt] = current_factor
    return aligned


def compute_etf_adj_factors(
    unadjusted_bars: Sequence[Mapping[str, Any]],
    dividend_rows: Sequence[Mapping[str, Any]],
) -> dict[date, Decimal]:
    """基于未复权 ETF 收盘价与分红事件表反推连续累积复权因子。"""
    ordered_bars: list[tuple[date, Decimal]] = []
    for row in unadjusted_bars:
        dt = parse_trade_date(_pick_first(row, ("date", "trade_date", "日期")))
        close_px = to_decimal(_pick_first(row, ("close", "收盘")))
        if dt is not None and close_px is not None and close_px > ZERO:
            ordered_bars.append((dt, close_px))
    ordered_bars.sort(key=lambda item: item[0])

    if not ordered_bars:
        return {}

    div_map: dict[date, Decimal] = {}
    cum_by_date: dict[date, Decimal] = {}
    for row in dividend_rows:
        dt = parse_trade_date(_pick_first(row, ("ex_date", "date", "除息日", "分红日期", "日期")))
        if dt is None:
            continue
        # 严格区分单次分红字段与新浪累计分红字段，严禁将历史累计分红直接当作单次派现叠乘
        single_div = to_decimal(_pick_first(row, ("dividend", "分红", "每份分红")))
        if single_div is not None:
            if single_div > ZERO:
                div_map[dt] = div_map.get(dt, ZERO) + single_div
            continue
        cum_div = to_decimal(_pick_first(row, ("累计分红",)))
        if cum_div is not None and cum_div >= ZERO:
            cum_by_date[dt] = cum_div

    if cum_by_date:
        prev_cum = ZERO
        for dt in sorted(cum_by_date.keys()):
            curr_cum = cum_by_date[dt]
            diff = curr_cum - prev_cum
            if diff > ZERO:
                div_map[dt] = div_map.get(dt, ZERO) + diff
            if curr_cum > prev_cum:
                prev_cum = curr_cum

    result: dict[date, Decimal] = {}
    cum_factor = ONE
    prev_close: Decimal | None = None
    for dt, close_px in ordered_bars:
        div = div_map.get(dt)
        if div is not None and prev_close is not None and prev_close > div:
            cum_factor = (cum_factor * (prev_close / (prev_close - div))).quantize(
                ADJ_QUANT, rounding=ROUND_HALF_UP
            )
        result[dt] = cum_factor
        prev_close = close_px
    return result


def normalize_daily_quote_row(
    row: Mapping[str, Any],
    *,
    source: Literal["sina", "tx", "em", "index_sina"],
    default_adj_factor: Decimal = ONE,
) -> DailyQuoteRecord:
    """将不同上游通道单行行情清洗为标准 DailyQuoteRecord（单位统一、比例小数化）。"""
    dt = parse_trade_date(_pick_first(row, ("trade_date", "date", "日期")))
    if dt is None:
        raise ValueError(f"缺少有效的交易日期字段：{row}")

    close_px = to_decimal(_pick_first(row, ("close", "收盘")))
    if close_px is None:
        raise ValueError(f"缺少有效的收盘价字段：{row}")

    open_px = to_decimal(_pick_first(row, ("open", "开盘")))
    high_px = to_decimal(_pick_first(row, ("high", "最高")))
    low_px = to_decimal(_pick_first(row, ("low", "最低")))
    pre_close_px = to_decimal(_pick_first(row, ("pre_close", "昨收")))

    raw_volume = to_decimal(_pick_first(row, ("volume", "成交量")))
    volume = (
        (raw_volume * HUNDRED).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        if raw_volume is not None and source == "em"
        else raw_volume
    )
    amount = to_decimal(_pick_first(row, ("amount", "成交额")))

    raw_turnover = to_decimal(_pick_first(row, ("turnover_rate", "turnover", "换手率")))
    turnover_rate = (
        (raw_turnover / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
        if raw_turnover is not None and source in {"em", "index_sina", "tx"}
        else raw_turnover
    )

    raw_pct = to_decimal(_pick_first(row, ("pct_change", "pct_chg", "涨跌幅")))
    pct_change = (
        (raw_pct / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
        if raw_pct is not None
        else None
    )

    raw_div = to_decimal(_pick_first(row, ("dividend_yield", "dv_ttm", "股息率")))
    dividend_yield = (
        (raw_div / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
        if raw_div is not None
        else None
    )

    adj_val = to_decimal(_pick_first(row, ("adj_factor",)))
    adj_factor = (
        adj_val.quantize(ADJ_QUANT, rounding=ROUND_HALF_UP)
        if adj_val is not None and adj_val > ZERO
        else default_adj_factor
    )

    return DailyQuoteRecord(
        trade_date=dt,
        open=open_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if open_px else None,
        high=high_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if high_px else None,
        low=low_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if low_px else None,
        close=close_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
        pre_close=(
            pre_close_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if pre_close_px else None
        ),
        volume=volume,
        amount=amount,
        turnover_rate=turnover_rate,
        pct_change=pct_change,
        adj_factor=adj_factor,
        pe_ttm=to_decimal(_pick_first(row, ("pe_ttm", "市盈率TTM"))),
        pb=to_decimal(_pick_first(row, ("pb", "市净率"))),
        ps_ttm=to_decimal(_pick_first(row, ("ps_ttm", "市销率TTM"))),
        dividend_yield=dividend_yield,
        total_mv=to_decimal(_pick_first(row, ("total_mv", "总市值"))),
    )


def compute_intraday_vwap(
    bars: Sequence[Mapping[str, Any]],
    *,
    asset_type: str,
    pre_close: Decimal | None = None,
) -> list[dict[str, Any]]:
    """计算分钟级分时点位与实时成交量加权均价（指数保持 avg_price=None）。"""
    cleaned: list[tuple[str, Mapping[str, Any]]] = []
    for row in bars:
        ts_val = _pick_first(row, ("timestamp", "day", "时间", "time"))
        if ts_val is None:
            continue
        ts_str = ts_val.isoformat() if isinstance(ts_val, datetime) else str(ts_val).strip()
        if not ts_str:
            continue
        cleaned.append((ts_str, row))

    cleaned.sort(key=lambda item: item[0])

    is_index = asset_type.upper() == "INDEX"
    current_day: str | None = None
    cum_amount = ZERO
    cum_volume = ZERO
    output: list[dict[str, Any]] = []

    for ts_str, row in cleaned:
        day_prefix = ts_str[:10] if len(ts_str) >= 10 and ts_str[4] == "-" else None
        if day_prefix is not None and day_prefix != current_day:
            current_day = day_prefix
            cum_amount = ZERO
            cum_volume = ZERO

        price = to_decimal(_pick_first(row, ("price", "close", "收盘", "最新价")))
        if price is None:
            continue
        price = price.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        raw_open = to_decimal(_pick_first(row, ("open", "开盘")))
        raw_high = to_decimal(_pick_first(row, ("high", "最高")))
        raw_low = to_decimal(_pick_first(row, ("low", "最低")))
        open_px = raw_open.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if raw_open else price
        high_px = raw_high.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if raw_high else price
        low_px = raw_low.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if raw_low else price
        volume = to_decimal(_pick_first(row, ("volume", "成交量")))
        amount = to_decimal(_pick_first(row, ("amount", "成交额")))
        upstream_avg = to_decimal(_pick_first(row, ("avg_price", "均价")))

        avg_price: Decimal | None = None
        if not is_index:
            if amount is not None and volume is not None and volume > ZERO:
                cum_amount += amount
                cum_volume += volume
            elif volume is not None and volume > ZERO:
                cum_amount += price * volume
                cum_volume += volume
            if cum_volume > ZERO:
                avg_price = (cum_amount / cum_volume).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            elif upstream_avg is not None:
                avg_price = upstream_avg.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)

        pct_change = (
            ((price - pre_close) / pre_close).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
            if pre_close is not None and pre_close > ZERO
            else None
        )

        output.append(
            {
                "timestamp": ts_str,
                "open": open_px,
                "high": high_px,
                "low": low_px,
                "price": price,
                "avg_price": avg_price,
                "volume": volume,
                "amount": amount,
                "pct_change": pct_change,
            }
        )

    return output


def to_pinyin_initials(name: str) -> str:
    """提取证券简称的大写拼音首字母缩写（例如 贵州茅台 -> GZMT）。"""
    clean = name.strip()
    if not clean:
        return ""
    try:
        pypinyin = importlib.import_module("pypinyin")
        letters = pypinyin.lazy_pinyin(clean, style=pypinyin.Style.FIRST_LETTER)
        initials = "".join(ch for token in letters for ch in str(token) if ch.isalnum())
        return initials.upper()[:64]
    except Exception:  # noqa: BLE001
        return "".join(ch for ch in clean if ch.isascii() and ch.isalnum()).upper()[:64]


def compute_adj_aware_prev_close_and_pct(
    *,
    close: Decimal,
    adj_factor: Decimal,
    existing_prev_close: Decimal | None,
    existing_change_pct: Decimal | None,
    prior_close: Decimal | None,
    prior_adj_factor: Decimal | None,
) -> tuple[Decimal | None, Decimal | None]:
    """基于前一日收盘价与前后复权因子比值推导除权安全的昨收价与日涨跌幅。"""
    effective_prev = existing_prev_close
    if effective_prev is None and prior_close is not None and prior_close > ZERO:
        prev_adj = prior_adj_factor if prior_adj_factor and prior_adj_factor > ZERO else ONE
        curr_adj = adj_factor if adj_factor > ZERO else ONE
        if prev_adj != curr_adj:
            effective_prev = (prior_close * prev_adj / curr_adj).quantize(
                PRICE_QUANT, rounding=ROUND_HALF_UP
            )
        else:
            effective_prev = prior_close.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)

    effective_pct = existing_change_pct
    if effective_pct is None and effective_prev is not None and effective_prev > ZERO:
        effective_pct = ((close - effective_prev) / effective_prev).quantize(
            PCT_QUANT, rounding=ROUND_HALF_UP
        )

    return effective_prev, effective_pct


def derive_missing_daily_changes(
    records: Sequence[DailyQuoteRecord],
    *,
    prior_quote: tuple[Decimal, Decimal] | None = None,
) -> list[DailyQuoteRecord]:
    """按交易日升序补齐 Sina 等无昨收/涨跌幅数据源缺失的 prev_close 与 change_pct。"""
    if not records:
        return []

    ordered = sorted(records, key=lambda r: r.trade_date)
    prev_close_val: Decimal | None = prior_quote[0] if prior_quote is not None else None
    prev_adj_val: Decimal | None = prior_quote[1] if prior_quote is not None else None

    result: list[DailyQuoteRecord] = []
    for rec in ordered:
        effective_prev, effective_pct = compute_adj_aware_prev_close_and_pct(
            close=rec.close,
            adj_factor=rec.adj_factor,
            existing_prev_close=rec.pre_close,
            existing_change_pct=rec.pct_change,
            prior_close=prev_close_val,
            prior_adj_factor=prev_adj_val,
        )
        if effective_prev != rec.pre_close or effective_pct != rec.pct_change:
            result.append(
                replace(
                    rec,
                    pre_close=effective_prev,
                    pct_change=effective_pct,
                )
            )
        else:
            result.append(rec)

        prev_close_val = rec.close
        prev_adj_val = rec.adj_factor

    return result


def normalize_market_activity_legu(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any] | None:
    """解析乐咕乐咕全市场赚钱效应数据，提取涨/平/跌家数与统计日期。"""
    item_map: dict[str, Any] = {}
    for row in rows:
        name = _pick_first(row, ("item", "项目"))
        if name is None:
            continue
        key = str(name).strip()
        if key:
            item_map[key] = _pick_first(row, ("value", "数值", "值"))

    def _to_int(val: Any) -> int | None:
        dec = to_decimal(val)
        return int(dec) if dec is not None else None

    def _to_ratio_4(val: Any) -> Decimal | None:
        if val is None:
            return None
        text = str(val).strip()
        is_pct = text.endswith("%")
        if is_pct:
            text = text[:-1].strip()
        dec = to_decimal(text)
        if dec is None:
            return None
        # 活跃度通常为百分数（如 68.50% 或 68.50），统一转为小数比例
        ratio = dec / HUNDRED if (is_pct or dec > ONE) else dec
        if ratio < ZERO:
            ratio = ZERO
        return ratio.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

    up_count = _to_int(item_map.get("上涨"))
    flat_count = _to_int(item_map.get("平盘"))
    down_count = _to_int(item_map.get("下跌"))
    if up_count is None and flat_count is None and down_count is None:
        return None

    stat_dt = parse_trade_date(item_map.get("统计日期"))
    result: dict[str, Any] = {
        "up_count": max(0, up_count or 0),
        "flat_count": max(0, flat_count or 0),
        "down_count": max(0, down_count or 0),
        "as_of_date": stat_dt.isoformat() if stat_dt is not None else None,
    }

    limit_up = _to_int(item_map.get("涨停"))
    if limit_up is None:
        limit_up = _to_int(item_map.get("真实涨停"))
    if limit_up is not None:
        result["limit_up_count"] = max(0, limit_up)

    limit_down = _to_int(item_map.get("跌停"))
    if limit_down is None:
        limit_down = _to_int(item_map.get("真实跌停"))
    if limit_down is not None:
        result["limit_down_count"] = max(0, limit_down)

    activity_pct = _to_ratio_4(item_map.get("活跃度"))
    if activity_pct is not None:
        result["activity_pct"] = activity_pct

    return result


def normalize_market_activity_cls(payload: Mapping[str, Any]) -> dict[str, Any] | None:
    """解析财联社全市场涨跌分布 JSON（data.up_down_dis），提取涨平跌、涨跌停与市场活跃度。"""
    data = payload.get("data")
    if not isinstance(data, Mapping):
        return None
    dist = data.get("up_down_dis")
    if not isinstance(dist, Mapping):
        return None

    def _to_nonneg_int(val: Any) -> int | None:
        dec = to_decimal(val)
        return max(0, int(dec)) if dec is not None else None

    up_count = _to_nonneg_int(dist.get("rise_num"))
    flat_count = _to_nonneg_int(dist.get("flat_num"))
    down_count = _to_nonneg_int(dist.get("fall_num"))
    if up_count is None or down_count is None:
        return None
    flat_resolved = flat_count or 0
    total = up_count + flat_resolved + down_count
    if total <= 0:
        return None

    result: dict[str, Any] = {
        "up_count": up_count,
        "flat_count": flat_resolved,
        "down_count": down_count,
        "as_of_date": None,
        "activity_pct": (Decimal(up_count) / Decimal(total)).quantize(
            Decimal("0.0001"), rounding=ROUND_HALF_UP
        ),
    }
    limit_up = _to_nonneg_int(dist.get("up_num"))
    if limit_up is not None:
        result["limit_up_count"] = limit_up
    limit_down = _to_nonneg_int(dist.get("down_num"))
    if limit_down is not None:
        result["limit_down_count"] = limit_down
    return result


def normalize_market_breadth_em_ulist(payload: Mapping[str, Any]) -> dict[str, Any] | None:
    """解析东财 push2 ulist 沪深北三大指数涨跌家数（f104涨/f105跌/f106平）汇总全市场广度。"""
    data = payload.get("data")
    if not isinstance(data, Mapping):
        return None
    diff = data.get("diff")
    if not isinstance(diff, Sequence) or isinstance(diff, (str, bytes)):
        return None

    up_total = 0
    down_total = 0
    flat_total = 0
    valid_items = 0
    for row in diff:
        if not isinstance(row, Mapping):
            continue
        u = to_decimal(row.get("f104"))
        d = to_decimal(row.get("f105"))
        f = to_decimal(row.get("f106"))
        if u is None and d is None and f is None:
            continue
        up_total += max(0, int(u)) if u is not None else 0
        down_total += max(0, int(d)) if d is not None else 0
        flat_total += max(0, int(f)) if f is not None else 0
        valid_items += 1

    total = up_total + down_total + flat_total
    if valid_items == 0 or total <= 0:
        return None

    return {
        "up_count": up_total,
        "flat_count": flat_total,
        "down_count": down_total,
        "as_of_date": None,
        "activity_pct": (Decimal(up_total) / Decimal(total)).quantize(
            Decimal("0.0001"), rounding=ROUND_HALF_UP
        ),
    }


def normalize_stock_valuation_row(row: Mapping[str, Any]) -> dict[str, Any] | None:
    """将东财 stock_value_em 单行估值数据清洗为标准日期与 Decimal 映射。"""
    dt = parse_trade_date(_pick_first(row, ("数据日期", "trade_date", "date")))
    if dt is None:
        return None
    return {
        "trade_date": dt,
        "pe_ttm": to_decimal(_pick_first(row, ("PE(TTM)", "pe_ttm"))),
        "pb": to_decimal(_pick_first(row, ("市净率", "pb"))),
        "ps_ttm": to_decimal(_pick_first(row, ("市销率", "ps_ttm"))),
        "total_market_cap": to_decimal(_pick_first(row, ("总市值", "total_market_cap"))),
        "circulating_market_cap": to_decimal(
            _pick_first(row, ("流通市值", "circulating_market_cap"))
        ),
    }


def _parse_compact_tx_timestamp(raw_ts: str) -> str | None:
    digits = "".join(ch for ch in raw_ts if ch.isdigit())
    if len(digits) < 8:
        return None
    dt_str = f"{digits[0:4]}-{digits[4:6]}-{digits[6:8]}"
    try:
        date.fromisoformat(dt_str)
    except ValueError:
        return None
    if len(digits) >= 14:
        return f"{dt_str} {digits[8:10]}:{digits[10:12]}:{digits[12:14]}"
    return f"{dt_str} 15:00:00"


def _parse_tx_order_levels(parts: list[str], start_idx: int) -> list[dict[str, Any]]:
    levels: list[dict[str, Any]] = []
    for offset in range(5):
        p_idx = start_idx + offset * 2
        v_idx = p_idx + 1
        if v_idx >= len(parts):
            break
        lvl_px = to_decimal(parts[p_idx])
        lvl_vol = to_decimal(parts[v_idx])
        if lvl_px is None or lvl_px <= ZERO or lvl_vol is None or lvl_vol <= ZERO:
            continue
        levels.append(
            {
                "price": lvl_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                "volume": int(lvl_vol),
            }
        )
    return levels


def parse_tx_realtime_quotes(
    raw_text: str,
    symbol_to_asset_id: Mapping[str, str],
) -> dict[str, dict[str, Any]]:
    """解析腾讯批量行情响应文本（qt.gtimg.cn/q=sh600036,...）并归一化单位为 Decimal。"""
    results: dict[str, dict[str, Any]] = {}
    if not raw_text:
        return results

    ten_thousand = Decimal("10000")
    yi = Decimal("100000000")

    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line or "=" not in line:
            continue
        left, right = line.split("=", 1)
        sina_sym = left.strip().removeprefix("v_").lower()
        asset_id = symbol_to_asset_id.get(sina_sym)
        if not asset_id:
            continue

        payload = right.strip().strip(";").strip().strip('"').strip("'")
        parts = payload.split("~")
        if len(parts) < 38:
            continue

        close_px = to_decimal(parts[3])
        if close_px is None or close_px <= ZERO:
            continue

        prev_px = to_decimal(parts[4])
        open_px = to_decimal(parts[5]) or close_px
        high_px = to_decimal(parts[33]) or close_px
        low_px = to_decimal(parts[34]) or close_px
        raw_vol = to_decimal(parts[6])
        raw_outer = to_decimal(parts[7]) if len(parts) > 7 else None
        raw_inner = to_decimal(parts[8]) if len(parts) > 8 else None
        raw_amt_wan = to_decimal(parts[37])
        raw_turn = to_decimal(parts[38]) if len(parts) > 38 else None
        raw_pe = to_decimal(parts[39]) if len(parts) > 39 else None
        raw_amp = to_decimal(parts[43]) if len(parts) > 43 else None
        raw_circ_mv_yi = to_decimal(parts[44]) if len(parts) > 44 else None
        raw_mv_yi = to_decimal(parts[45]) if len(parts) > 45 else None
        raw_pb = to_decimal(parts[46]) if len(parts) > 46 else None
        raw_limit_up = to_decimal(parts[47]) if len(parts) > 47 else None
        raw_limit_down = to_decimal(parts[48]) if len(parts) > 48 else None
        raw_vol_ratio = to_decimal(parts[49]) if len(parts) > 49 else None
        is_etf = len(parts) > 61 and parts[61].strip().upper() == "ETF"
        raw_fund_shares = to_decimal(parts[72]) if is_etf and len(parts) > 72 else None
        raw_premium_pct = to_decimal(parts[77]) if is_etf and len(parts) > 77 else None
        raw_iopv = to_decimal(parts[78]) if is_etf and len(parts) > 78 else None
        ts_str = _parse_compact_tx_timestamp(parts[30]) or f"{date.today().isoformat()} 15:00:00"

        bids = _parse_tx_order_levels(parts, 9)
        asks = _parse_tx_order_levels(parts, 19)
        bid_total = sum(int(lvl["volume"]) for lvl in bids)
        ask_total = sum(int(lvl["volume"]) for lvl in asks)
        total_book_vol = bid_total + ask_total
        bid_ask_diff: int | None = (bid_total - ask_total) if (bids or asks) else None
        bid_ask_ratio: Decimal | None = (
            (Decimal(bid_total - ask_total) / Decimal(total_book_vol)).quantize(
                Decimal("0.0001"), rounding=ROUND_HALF_UP
            )
            if total_book_vol > 0
            else None
        )

        close_q = close_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        prev_q = (
            prev_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            if prev_px is not None and prev_px > ZERO
            else None
        )
        pct_q = (
            ((close_q - prev_q) / prev_q).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
            if prev_q is not None and prev_q > ZERO
            else None
        )
        iopv_q = (
            raw_iopv.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            if raw_iopv is not None and raw_iopv > ZERO
            else None
        )
        if raw_premium_pct is not None:
            premium_q: Decimal | None = (raw_premium_pct / HUNDRED).quantize(
                PCT_QUANT, rounding=ROUND_HALF_UP
            )
        elif iopv_q is not None and iopv_q > ZERO:
            premium_q = ((close_q - iopv_q) / iopv_q).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
        else:
            premium_q = None
        fund_shares_q = (
            raw_fund_shares.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            if raw_fund_shares is not None and raw_fund_shares > ZERO
            else None
        )
        fund_scale_q = (
            (fund_shares_q * close_q).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            if fund_shares_q is not None
            else None
        )

        results[asset_id] = {
            "asset_id": asset_id,
            "timestamp": ts_str,
            "trade_date": ts_str[:10],
            "open": open_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
            "high": max(high_px, close_q).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
            "low": min(low_px, close_q).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
            "close": close_q,
            "prev_close": prev_q,
            "change_pct": pct_q,
            "volume": (
                (raw_vol * HUNDRED).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_vol is not None and raw_vol >= ZERO
                else None
            ),
            "amount": (
                (raw_amt_wan * ten_thousand).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_amt_wan is not None and raw_amt_wan >= ZERO
                else None
            ),
            "turnover_rate": (
                (raw_turn / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                if raw_turn is not None and raw_turn >= ZERO
                else None
            ),
            "pe_ttm": (
                raw_pe.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_pe is not None and raw_pe > ZERO
                else None
            ),
            "pb": (
                raw_pb.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_pb is not None and raw_pb > ZERO
                else None
            ),
            "total_market_cap": (
                (raw_mv_yi * yi).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_mv_yi is not None and raw_mv_yi > ZERO
                else None
            ),
            "circulating_market_cap": (
                (raw_circ_mv_yi * yi).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_circ_mv_yi is not None and raw_circ_mv_yi > ZERO
                else None
            ),
            "outer_vol": int(raw_outer) if raw_outer is not None and raw_outer >= ZERO else None,
            "inner_vol": int(raw_inner) if raw_inner is not None and raw_inner >= ZERO else None,
            "bids": bids,
            "asks": asks,
            "bid_ask_diff": bid_ask_diff,
            "bid_ask_ratio": bid_ask_ratio,
            "amplitude": (
                (raw_amp / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                if raw_amp is not None and raw_amp >= ZERO
                else None
            ),
            "limit_up": (
                raw_limit_up.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_limit_up is not None and raw_limit_up > ZERO
                else None
            ),
            "limit_down": (
                raw_limit_down.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if raw_limit_down is not None and raw_limit_down > ZERO
                else None
            ),
            "volume_ratio": (
                raw_vol_ratio.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                if raw_vol_ratio is not None and raw_vol_ratio >= ZERO
                else None
            ),
            "iopv": iopv_q,
            "premium_rate": premium_q,
            "fund_shares": fund_shares_q,
            "fund_scale": fund_scale_q,
        }

    return results
