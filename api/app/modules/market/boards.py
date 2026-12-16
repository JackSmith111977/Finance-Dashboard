"""行业板块日 K 与分钟分时行情服务（支撑图表跨品种板块叠加，带分级内存缓存）。"""

from __future__ import annotations

import logging
import threading
import time
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal
from urllib.parse import unquote

from app.core.config import settings
from app.core.schemas import FreshnessMeta
from app.modules.market.schemas import (
    AssetIntradayResponse,
    AssetKlineResponse,
    IntradayBarItem,
    KlineBarItem,
)
from app.plugins.providers.intraday_cache import compute_cn_market_intraday_ttl
from app.plugins.providers.normalizers import (
    HUNDRED,
    PCT_QUANT,
    PRICE_QUANT,
    ZERO,
    parse_trade_date,
    to_decimal,
)

logger = logging.getLogger(__name__)

_CACHE_LOCK = threading.Lock()
_BOARD_NAME_LIST_CACHE: tuple[float, list[str]] | None = None
_BOARD_KLINE_CACHE: dict[tuple[str, str], tuple[float, AssetKlineResponse]] = {}
_BOARD_INTRADAY_CACHE: dict[tuple[str, str], tuple[float, AssetIntradayResponse]] = {}

# 常见申万行业与东财行业名称别名映射（本地查无精确匹配时作为补充桥接）
_BOARD_NAME_ALIAS: dict[str, tuple[str, ...]] = {
    "白酒": ("酿酒行业", "食品饮料"),
    "医药生物": ("化学制药", "中药", "生物制品", "医疗器械"),
    "非银金融": ("证券", "保险", "多元金融"),
    "计算机": ("软件开发", "IT服务", "计算机设备"),
    "电子": ("半导体", "消费电子", "光学光电子", "元件"),
    "电气设备": ("电网设备", "电源设备", "光伏设备", "电池"),
    "电力设备": ("电网设备", "电池", "光伏设备", "风电设备"),
    "国防军工": ("航天航空", "船舶制造"),
    "传媒": ("游戏", "文化传媒", "互联网服务"),
    "交通运输": ("航运港口", "铁路公路", "航空机场", "物流行业"),
    "建筑装饰": ("工程建设", "装修装饰"),
    "建筑材料": ("水泥建材", "装修建材"),
    "化工": ("化学制品", "化学原料", "农化制品"),
    "基础化工": ("化学制品", "化学原料"),
    "食品饮料": ("食品饮料", "酿酒行业"),
    "机械设备": ("专用设备", "通用设备", "工程机械"),
    "公用事业": ("电力行业", "燃气"),
    "商贸零售": ("商业百货", "贸易行业"),
}


def clear_board_cache() -> None:
    """清空板块日 K 与分时内存缓存（供单测隔离使用）。"""
    global _BOARD_NAME_LIST_CACHE
    with _CACHE_LOCK:
        _BOARD_NAME_LIST_CACHE = None
        _BOARD_KLINE_CACHE.clear()
        _BOARD_INTRADAY_CACHE.clear()


def _strip_board_suffix(name: str) -> str:
    clean = name.strip()
    for suffix in ("Ⅲ", "Ⅱ", "Ⅰ", "行业", "板块"):
        if clean.endswith(suffix) and len(clean) > len(suffix):
            clean = clean[: -len(suffix)].strip()
    return clean


def _get_em_board_names() -> list[str]:
    global _BOARD_NAME_LIST_CACHE
    now_mono = time.monotonic()
    with _CACHE_LOCK:
        cached = _BOARD_NAME_LIST_CACHE
    if cached is not None and cached[0] > now_mono:
        return list(cached[1])

    import akshare as ak  # type: ignore[import-untyped]

    df = ak.stock_board_industry_name_em()
    if df is None or df.empty:
        return []
    names: list[str] = []
    for row in df.to_dict(orient="records"):
        raw = row.get("板块名称")
        if raw is not None:
            s = str(raw).strip()
            if s:
                names.append(s)
    with _CACHE_LOCK:
        _BOARD_NAME_LIST_CACHE = (time.monotonic() + 6 * 3600, names)
    return names


def _resolve_em_board_name(board_name: str) -> str:
    raw = board_name.strip()
    if not raw:
        return raw
    try:
        candidates = _get_em_board_names()
    except Exception as exc:  # noqa: BLE001
        logger.warning("board_names_em_failed: %s", exc)
        return raw

    if not candidates:
        return raw
    if raw in candidates:
        return raw

    stripped = _strip_board_suffix(raw)
    if stripped in candidates:
        return stripped

    for alias in _BOARD_NAME_ALIAS.get(stripped, ()):
        if alias in candidates:
            return alias

    for cand in candidates:
        if stripped and (stripped in cand or cand in stripped):
            return cand
    return raw


def _parse_em_kline_rows(rows: list[dict[str, Any]]) -> list[KlineBarItem]:
    parsed: list[
        tuple[
            date, Decimal, Decimal, Decimal, Decimal, Decimal | None, Decimal | None, Decimal | None
        ]
    ] = []
    for row in rows:
        dt = parse_trade_date(row.get("日期"))
        open_px = to_decimal(row.get("开盘") if "开盘" in row else row.get("开盘价"))
        close_px = to_decimal(row.get("收盘") if "收盘" in row else row.get("收盘价"))
        high_px = to_decimal(row.get("最高") if "最高" in row else row.get("最高价"))
        low_px = to_decimal(row.get("最低") if "最低" in row else row.get("最低价"))
        if dt is None or close_px is None or close_px <= ZERO:
            continue
        o = (open_px if open_px is not None and open_px > ZERO else close_px).quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
        c = close_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        h = max(high_px if high_px is not None and high_px > ZERO else c, o, c).quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
        lo = min(low_px if low_px is not None and low_px > ZERO else c, o, c).quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
        vol = to_decimal(row.get("成交量"))
        amt = to_decimal(row.get("成交额"))
        turn_raw = to_decimal(row.get("换手率"))
        turn = (
            (turn_raw / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
            if turn_raw is not None and turn_raw >= ZERO
            else None
        )
        parsed.append(
            (
                dt,
                o,
                h,
                lo,
                c,
                vol.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if vol is not None else None,
                amt.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if amt is not None else None,
                turn,
            )
        )

    parsed.sort(key=lambda item: item[0])
    bars: list[KlineBarItem] = []
    for idx, (dt, o, h, lo, c, vol, amt, turn) in enumerate(parsed):
        prev_c = parsed[idx - 1][4] if idx > 0 else None
        pct = (
            ((c - prev_c) / prev_c).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
            if prev_c is not None and prev_c > ZERO
            else None
        )
        bars.append(
            KlineBarItem(
                trade_date=dt,
                open=o,
                high=h,
                low=lo,
                close=c,
                prev_close=prev_c,
                change_pct=pct,
                volume=vol,
                amount=amt,
                turnover_rate=turn,
            )
        )
    return bars


def _fetch_board_kline_bars(
    board_name: str, period: Literal["1D", "1W", "1M"]
) -> list[KlineBarItem]:
    import akshare as ak  # type: ignore[import-untyped]

    today = date.today()
    lookback_days = 730 if period == "1D" else 1825
    start_str = (today - timedelta(days=lookback_days)).strftime("%Y%m%d")
    end_str = today.strftime("%Y%m%d")
    period_label = {"1D": "日k", "1W": "周k", "1M": "月k"}[period]

    resolved_name = _resolve_em_board_name(board_name)
    try:
        df = ak.stock_board_industry_hist_em(
            symbol=resolved_name,
            start_date=start_str,
            end_date=end_str,
            period=period_label,
            adjust="",
        )
        if df is not None and not df.empty:
            rows = [{str(k): v for k, v in r.items()} for r in df.to_dict(orient="records")]
            bars = _parse_em_kline_rows(rows)
            if bars:
                return bars
    except Exception as exc:  # noqa: BLE001
        logger.warning("board_kline_em_failed (%s -> %s): %s", board_name, resolved_name, exc)

    if period == "1D":
        try:
            ths_name = _strip_board_suffix(board_name)
            df_ths = ak.stock_board_industry_index_ths(
                symbol=ths_name,
                start_date=start_str,
                end_date=end_str,
            )
            if df_ths is not None and not df_ths.empty:
                rows = [{str(k): v for k, v in r.items()} for r in df_ths.to_dict(orient="records")]
                return _parse_em_kline_rows(rows)
        except Exception as exc:  # noqa: BLE001
            logger.warning("board_kline_ths_fallback_failed (%s): %s", board_name, exc)

    return []


def get_board_kline(
    board_name: str,
    *,
    period: Literal["1D", "1W", "1M"] = "1D",
) -> AssetKlineResponse:
    """获取行业板块日/周/月 K 线序列（带分级内存缓存与安全降级）。"""
    clean_name = unquote(board_name).strip()
    asset_id = f"BOARD:{clean_name}"
    cache_key = (clean_name, period)

    now_mono = time.monotonic()
    with _CACHE_LOCK:
        cached = _BOARD_KLINE_CACHE.get(cache_key)
    if cached is not None and cached[0] > now_mono:
        return cached[1]

    if not settings.enable_live_sync or not clean_name:
        return AssetKlineResponse(
            asset_id=asset_id,
            period=period,
            adjust="none",
            bars=[],
            freshness=FreshnessMeta(
                source_mode="EOD",
                as_of=None,
                is_stale=False,
                sync_status="READY",
            ),
        )

    try:
        bars = _fetch_board_kline_bars(clean_name, period)
        if not bars:
            raise ValueError(f"未获取到行业板块 {clean_name} 的有效 K 线数据")
        as_of_dt = datetime.now(UTC)
        ttl = compute_cn_market_intraday_ttl(as_of_dt)
        resp = AssetKlineResponse(
            asset_id=asset_id,
            period=period,
            adjust="none",
            bars=bars,
            freshness=FreshnessMeta(
                source_mode="INTRADAY_CACHE",
                as_of=bars[-1].trade_date,
                as_of_time=as_of_dt,
                is_stale=False,
                sync_status="READY",
            ),
        )
        with _CACHE_LOCK:
            _BOARD_KLINE_CACHE[cache_key] = (time.monotonic() + ttl, resp)
        return resp
    except Exception as exc:  # noqa: BLE001
        logger.warning("board_kline_fetch_failed (%s): %s", clean_name, exc)
        if cached is not None:
            old_resp = cached[1]
            return AssetKlineResponse(
                asset_id=old_resp.asset_id,
                period=old_resp.period,
                adjust=old_resp.adjust,
                bars=old_resp.bars,
                freshness=FreshnessMeta(
                    source_mode="STALE_FALLBACK",
                    as_of=old_resp.freshness.as_of,
                    as_of_time=old_resp.freshness.as_of_time,
                    is_stale=True,
                    sync_status="DEFERRED",
                    retry_after_sec=60,
                ),
            )
        return AssetKlineResponse(
            asset_id=asset_id,
            period=period,
            adjust="none",
            bars=[],
            freshness=FreshnessMeta(
                source_mode="STALE_FALLBACK",
                as_of=None,
                is_stale=True,
                sync_status="DEFERRED",
                retry_after_sec=60,
            ),
        )


def _derive_board_prev_close(clean_name: str, first_bar_time: str, first_open: Decimal) -> Decimal:
    """结合板块日 K 收盘价推导准确的昨收基线；不可得时回退当日首柱开盘价。"""
    first_dt = parse_trade_date(first_bar_time[:10])
    kline_resp = get_board_kline(clean_name, period="1D")
    if kline_resp.bars:
        if first_dt is not None:
            prior = [b for b in kline_resp.bars if b.trade_date < first_dt]
            if prior:
                return prior[-1].close
        if len(kline_resp.bars) >= 2:
            return kline_resp.bars[-2].close
        return kline_resp.bars[-1].close
    return first_open


def get_board_intraday(
    board_name: str,
    *,
    range_mode: Literal["1D", "5D"] = "1D",
) -> AssetIntradayResponse:
    """获取行业板块 1D/5D 分钟级分时序列（带分级内存缓存与昨收归一化基线）。"""
    clean_name = unquote(board_name).strip()
    asset_id = f"BOARD:{clean_name}"
    period_num = 1 if range_mode == "1D" else 5
    cache_key = (clean_name, range_mode)

    now_mono = time.monotonic()
    with _CACHE_LOCK:
        cached = _BOARD_INTRADAY_CACHE.get(cache_key)
    if cached is not None and cached[0] > now_mono:
        return cached[1]

    if not settings.enable_live_sync or not clean_name:
        return AssetIntradayResponse(
            asset_id=asset_id,
            range=range_mode,
            period=period_num,
            prev_close=None,
            bars=[],
            freshness=FreshnessMeta(
                source_mode="EOD",
                as_of=None,
                is_stale=False,
                sync_status="READY",
            ),
        )

    try:
        import akshare as ak  # type: ignore[import-untyped]

        resolved_name = _resolve_em_board_name(clean_name)
        df = ak.stock_board_industry_hist_min_em(symbol=resolved_name, period=str(period_num))
        if df is None or df.empty:
            raise ValueError(f"行业板块 {clean_name} 分钟分时为空")

        bars: list[IntradayBarItem] = []
        for raw_row in df.to_dict(orient="records"):
            row = {str(k): v for k, v in raw_row.items()}
            bar_time = str(row.get("日期时间") or "").strip()
            close_px = to_decimal(row.get("收盘"))
            if not bar_time or close_px is None or close_px <= ZERO:
                continue
            open_px = to_decimal(row.get("开盘")) or close_px
            high_px = to_decimal(row.get("最高")) or close_px
            low_px = to_decimal(row.get("最低")) or close_px
            vol = to_decimal(row.get("成交量"))
            amt = to_decimal(row.get("成交额"))
            avg_px = to_decimal(row.get("最新价"))

            bars.append(
                IntradayBarItem(
                    bar_time=bar_time,
                    open=open_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                    high=high_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                    low=low_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                    close=close_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                    volume=vol.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if vol else None,
                    amount=amt.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if amt else None,
                    avg_price=(
                        avg_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                        if avg_px is not None and avg_px > ZERO
                        else None
                    ),
                )
            )

        if not bars:
            raise ValueError(f"行业板块 {clean_name} 无有效分钟柱")

        ordered_days: list[str] = []
        seen_days: set[str] = set()
        for bar in bars:
            day = bar.bar_time[:10]
            if len(day) == 10 and day[4] == "-" and day[7] == "-" and day not in seen_days:
                seen_days.add(day)
                ordered_days.append(day)
        if ordered_days:
            keep_days = {ordered_days[-1]} if range_mode == "1D" else set(ordered_days[-5:])
            bars = [b for b in bars if b.bar_time[:10] in keep_days] or bars

        prev_close = _derive_board_prev_close(clean_name, bars[0].bar_time, bars[0].open)
        as_of_dt = datetime.now(UTC)
        as_of_date = parse_trade_date(bars[-1].bar_time[:10]) or as_of_dt.date()
        ttl = compute_cn_market_intraday_ttl(as_of_dt)

        resp = AssetIntradayResponse(
            asset_id=asset_id,
            range=range_mode,
            period=period_num,
            prev_close=prev_close,
            bars=bars,
            freshness=FreshnessMeta(
                source_mode="INTRADAY_CACHE",
                as_of=as_of_date,
                as_of_time=as_of_dt,
                is_stale=False,
                sync_status="READY",
            ),
        )
        with _CACHE_LOCK:
            _BOARD_INTRADAY_CACHE[cache_key] = (time.monotonic() + ttl, resp)
        return resp
    except Exception as exc:  # noqa: BLE001
        logger.warning("board_intraday_fetch_failed (%s): %s", clean_name, exc)
        if cached is not None:
            old_resp = cached[1]
            return AssetIntradayResponse(
                asset_id=old_resp.asset_id,
                range=old_resp.range,
                period=old_resp.period,
                prev_close=old_resp.prev_close,
                bars=old_resp.bars,
                freshness=FreshnessMeta(
                    source_mode="STALE_FALLBACK",
                    as_of=old_resp.freshness.as_of,
                    as_of_time=old_resp.freshness.as_of_time,
                    is_stale=True,
                    sync_status="DEFERRED",
                    retry_after_sec=60,
                ),
            )
        return AssetIntradayResponse(
            asset_id=asset_id,
            range=range_mode,
            period=period_num,
            prev_close=None,
            bars=[],
            freshness=FreshnessMeta(
                source_mode="STALE_FALLBACK",
                as_of=None,
                is_stale=True,
                sync_status="DEFERRED",
                retry_after_sec=60,
            ),
        )
