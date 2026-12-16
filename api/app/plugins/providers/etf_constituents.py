"""ETF 净值档案、每日 PCF 清单、季报重仓及指数成分股权重适配模块。"""

from __future__ import annotations

import logging
import re
import threading
import time
from calendar import monthrange
from collections.abc import Sequence
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.core.resilience import UpstreamError
from app.plugins.providers.akshare_provider import AKShareProvider, _df_to_records
from app.plugins.providers.normalizers import (
    HUNDRED,
    PCT_QUANT,
    PRICE_QUANT,
    ZERO,
    parse_trade_date,
    to_decimal,
)

logger = logging.getLogger("app.providers.etf_constituents")

_QUARTER_RE = re.compile(r"(\d{4})\D+(\d)\D*季")
_ETF_PROFILE_TTL_SEC = 1800
_etf_profile_lock = threading.Lock()
_etf_profile_cache: tuple[float, dict[str, dict[str, Any]]] | None = None

_PCF_MARKET_EXCHANGE_MAP: dict[str, str] = {
    "101": "SSE",
    "102": "SZSE",
    "105": "BSE",
}


def _clean_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text or text in {"-", "--", "nan", "NaN", "None", "null", "NULL"}:
        return None
    return text


def _normalize_code(raw: Any) -> str:
    text = _clean_text(raw) or ""
    if "." in text:
        text = text.split(".", 1)[0]
    return text.strip()


def _parse_quarter_end_date(label: str | None) -> date | None:
    if not label:
        return None
    match = _QUARTER_RE.search(label)
    if not match:
        return None
    year = int(match.group(1))
    quarter = int(match.group(2))
    if quarter not in {1, 2, 3, 4}:
        return None
    month = quarter * 3
    day = monthrange(year, month)[1]
    return date(year, month, day)


def _map_exchange_label(raw: Any) -> str | None:
    text = _clean_text(raw)
    if not text:
        return None
    if text in _PCF_MARKET_EXCHANGE_MAP:
        return _PCF_MARKET_EXCHANGE_MAP[text]
    if "上海" in text or text.upper() in {"SSE", "SH"}:
        return "SSE"
    if "深圳" in text or text.upper() in {"SZSE", "SZ"}:
        return "SZSE"
    if "北京" in text or text.upper() in {"BSE", "BJ"}:
        return "BSE"
    return None


def fetch_etf_profile_map(
    provider: AKShareProvider,
    *,
    use_cache: bool = True,
) -> dict[str, dict[str, Any]]:
    """拉取全市场场内 ETF 官方单位净值与申赎状态（同花顺通道，进程内缓存 30 分钟）。"""
    global _etf_profile_cache

    allow_process_cache = use_cache and not provider._has_injected_ak
    if allow_process_cache:
        with _etf_profile_lock:
            if (
                _etf_profile_cache is not None
                and (time.monotonic() - _etf_profile_cache[0]) < _ETF_PROFILE_TTL_SEC
            ):
                return _etf_profile_cache[1]

    ak = provider._get_ak()
    rows = provider._breakers.execute(
        "em_datacenter",
        lambda: _df_to_records(ak.fund_etf_spot_ths()),
        provider=provider.provider_id,
        data_type="etf_spot_ths",
        asset_id="CN_ETF_ALL",
    )

    profile_map: dict[str, dict[str, Any]] = {}
    for row in rows:
        code = _normalize_code(row.get("基金代码") or row.get("symbol") or row.get("code"))
        if not code:
            continue
        unit_nav = to_decimal(row.get("当前-单位净值") or row.get("最新-单位净值"))
        acc_nav = to_decimal(row.get("当前-累计净值") or row.get("最新-累计净值"))
        raw_growth_pct = to_decimal(row.get("增长率"))
        nav_change_pct = (
            (raw_growth_pct / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
            if raw_growth_pct is not None
            else None
        )
        nav_date = parse_trade_date(row.get("最新-交易日") or row.get("查询日期"))
        profile_map[code] = {
            "unit_nav": (
                unit_nav.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if unit_nav is not None and unit_nav > ZERO
                else None
            ),
            "acc_nav": (
                acc_nav.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                if acc_nav is not None and acc_nav > ZERO
                else None
            ),
            "nav_date": nav_date,
            "nav_change_pct": nav_change_pct,
            "subscribe_status": _clean_text(row.get("申购状态")),
            "redeem_status": _clean_text(row.get("赎回状态")),
            "fund_type": _clean_text(row.get("基金类型")),
        }

    if allow_process_cache and profile_map:
        with _etf_profile_lock:
            _etf_profile_cache = (time.monotonic(), profile_map)
    return profile_map


def fetch_etf_pcf_constituents(
    provider: AKShareProvider,
    symbol: str,
) -> dict[str, Any] | None:
    """获取 ETF 每日申购赎回清单（PCF），返回日期、申赎单位净值及成分明细。"""
    ak = provider._get_ak()
    code = _normalize_code(symbol)
    raw_rows = provider._breakers.execute(
        "em_datacenter",
        lambda: _df_to_records(ak.fund_etf_pcf(symbol=code)),
        provider=provider.provider_id,
        data_type="etf_pcf",
        asset_id=code,
    )
    if not raw_rows:
        return None

    as_of_date: date | None = None
    creation_unit_nav: Decimal | None = None
    items: list[dict[str, Any]] = []
    seen_symbols: set[str] = set()

    for row in raw_rows:
        row_date = parse_trade_date(row.get("交易日期") or row.get("trade_date"))
        if as_of_date is None and row_date is not None:
            as_of_date = row_date
        if creation_unit_nav is None:
            unit_nav = to_decimal(row.get("申赎单位净值"))
            if unit_nav is not None and unit_nav > ZERO:
                creation_unit_nav = unit_nav

        sec_code = _normalize_code(row.get("证券代码") or row.get("symbol"))
        sec_name = _clean_text(row.get("证券简称") or row.get("name"))
        if not sec_code or not sec_name or sec_code in seen_symbols:
            continue
        seen_symbols.add(sec_code)

        shares_val = to_decimal(row.get("证券数量") or row.get("shares"))
        sub_amt = to_decimal(row.get("申购替代金额") or row.get("赎回替代金额"))
        exchange = _map_exchange_label(row.get("市场代码"))
        items.append(
            {
                "symbol": sec_code,
                "name": sec_name,
                "exchange": exchange,
                "shares": (
                    shares_val.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                    if shares_val is not None and shares_val >= ZERO
                    else None
                ),
                "substitute_amount": (
                    sub_amt.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                    if sub_amt is not None and sub_amt > ZERO
                    else None
                ),
            }
        )

    if not items:
        return None
    return {
        "as_of_date": as_of_date or date.today(),
        "creation_unit_nav": creation_unit_nav,
        "rows": items,
    }


def fetch_etf_quarterly_constituents(
    provider: AKShareProvider,
    symbol: str,
) -> dict[str, Any] | None:
    """获取 ETF 最新季度前十大重仓明细（作为无 PCF 基金的兜底持仓通道）。"""
    ak = provider._get_ak()
    code = _normalize_code(symbol)
    current_year = date.today().year
    candidate_rows: list[dict[str, Any]] = []

    for year in (current_year, current_year - 1):
        try:
            rows = provider._breakers.execute(
                "em_datacenter",
                lambda target_year=str(year): _df_to_records(
                    ak.fund_portfolio_hold_em(symbol=code, date=target_year)
                ),
                provider=provider.provider_id,
                data_type="etf_quarterly_hold",
                asset_id=code,
            )
            if rows:
                candidate_rows = rows
                break
        except UpstreamError as err:
            if err.category == "INVALID_TARGET":
                continue
            raise

    if not candidate_rows:
        return None

    dated_rows: list[tuple[date, str, dict[str, Any]]] = []
    for row in candidate_rows:
        q_label = _clean_text(row.get("季度"))
        q_date = _parse_quarter_end_date(q_label) or date.today()
        dated_rows.append((q_date, q_label or "季报重仓", row))

    latest_date, latest_label, _ = max(dated_rows, key=lambda item: item[0])
    items: list[dict[str, Any]] = []
    seen_symbols: set[str] = set()

    for q_date, _, row in dated_rows:
        if q_date != latest_date:
            continue
        sec_code = _normalize_code(row.get("股票代码") or row.get("symbol"))
        sec_name = _clean_text(row.get("股票名称") or row.get("name"))
        if not sec_code or not sec_name or sec_code in seen_symbols:
            continue
        seen_symbols.add(sec_code)
        raw_pct = to_decimal(row.get("占净值比例") or row.get("weight"))
        raw_shares_wan = to_decimal(row.get("持股数"))
        shares_val = (
            (raw_shares_wan * Decimal("10000")).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            if raw_shares_wan is not None and raw_shares_wan >= ZERO
            else None
        )
        items.append(
            {
                "symbol": sec_code,
                "name": sec_name,
                "exchange": None,
                "weight": (
                    (raw_pct / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                    if raw_pct is not None and raw_pct >= ZERO
                    else None
                ),
                "shares": shares_val,
            }
        )

    if not items:
        return None
    items.sort(key=lambda item: item.get("weight") or ZERO, reverse=True)
    return {
        "as_of_date": latest_date,
        "report_label": latest_label,
        "rows": items,
    }


def fetch_etf_industry_allocation(
    provider: AKShareProvider,
    symbol: str,
) -> list[dict[str, Any]]:
    """获取基金季报披露的最新证监会行业配置占比。"""
    ak = provider._get_ak()
    code = _normalize_code(symbol)
    current_year = date.today().year
    candidate_rows: list[dict[str, Any]] = []

    for year in (current_year, current_year - 1):
        try:
            rows = provider._breakers.execute(
                "em_datacenter",
                lambda target_year=str(year): _df_to_records(
                    ak.fund_portfolio_industry_allocation_em(symbol=code, date=target_year)
                ),
                provider=provider.provider_id,
                data_type="etf_industry_allocation",
                asset_id=code,
            )
            if rows:
                candidate_rows = rows
                break
        except UpstreamError as err:
            if err.category == "INVALID_TARGET":
                continue
            raise

    if not candidate_rows:
        return []

    dated: list[tuple[date, dict[str, Any]]] = []
    for row in candidate_rows:
        dt = parse_trade_date(row.get("截止时间") or row.get("date"))
        if dt is not None:
            dated.append((dt, row))
    if not dated:
        return []

    latest_dt = max(dt for dt, _ in dated)
    allocations: list[dict[str, Any]] = []
    for dt, row in dated:
        if dt != latest_dt:
            continue
        ind_name = _clean_text(row.get("行业类别") or row.get("industry_name"))
        raw_pct = to_decimal(row.get("占净值比例") or row.get("weight"))
        if not ind_name or raw_pct is None or raw_pct <= ZERO:
            continue
        allocations.append(
            {
                "industry_name": ind_name,
                "weight": (raw_pct / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP),
            }
        )

    allocations.sort(key=lambda item: item["weight"], reverse=True)
    return allocations


def _parse_csindex_rows(raw_rows: Sequence[dict[str, Any]]) -> dict[str, Any] | None:
    if not raw_rows:
        return None
    dated: list[tuple[date, dict[str, Any]]] = []
    for row in raw_rows:
        dt = parse_trade_date(row.get("日期") or row.get("date"))
        if dt is not None:
            dated.append((dt, row))
    latest_dt = max((dt for dt, _ in dated), default=date.today())

    items: list[dict[str, Any]] = []
    seen_symbols: set[str] = set()
    for row in raw_rows:
        dt = parse_trade_date(row.get("日期") or row.get("date"))
        if dated and dt != latest_dt:
            continue
        sec_code = _normalize_code(row.get("成分券代码") or row.get("symbol"))
        sec_name = _clean_text(row.get("成分券名称") or row.get("name"))
        if not sec_code or not sec_name or sec_code in seen_symbols:
            continue
        seen_symbols.add(sec_code)
        raw_pct = to_decimal(row.get("权重") or row.get("weight"))
        items.append(
            {
                "symbol": sec_code,
                "name": sec_name,
                "exchange": _map_exchange_label(row.get("交易所")),
                "weight": (
                    (raw_pct / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                    if raw_pct is not None and raw_pct >= ZERO
                    else None
                ),
                "industry_name": None,
            }
        )
    if not items:
        return None
    items.sort(key=lambda item: item.get("weight") or ZERO, reverse=True)
    return {
        "as_of_date": latest_dt,
        "source_label": "中证指数官方权重",
        "rows": items,
    }


def _parse_cni_rows(raw_rows: Sequence[dict[str, Any]]) -> dict[str, Any] | None:
    if not raw_rows:
        return None
    dated: list[tuple[date, dict[str, Any]]] = []
    for row in raw_rows:
        dt = parse_trade_date(row.get("日期") or row.get("date"))
        if dt is not None:
            dated.append((dt, row))
    latest_dt = max((dt for dt, _ in dated), default=date.today())

    items: list[dict[str, Any]] = []
    seen_symbols: set[str] = set()
    for row in raw_rows:
        dt = parse_trade_date(row.get("日期") or row.get("date"))
        if dated and dt != latest_dt:
            continue
        sec_code = _normalize_code(row.get("样本代码") or row.get("symbol"))
        sec_name = _clean_text(row.get("样本简称") or row.get("name"))
        if not sec_code or not sec_name or sec_code in seen_symbols:
            continue
        seen_symbols.add(sec_code)
        raw_pct = to_decimal(row.get("权重") or row.get("weight"))
        items.append(
            {
                "symbol": sec_code,
                "name": sec_name,
                "exchange": None,
                "weight": (
                    (raw_pct / HUNDRED).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                    if raw_pct is not None and raw_pct >= ZERO
                    else None
                ),
                "industry_name": _clean_text(row.get("所属行业") or row.get("industry_name")),
            }
        )
    if not items:
        return None
    items.sort(key=lambda item: item.get("weight") or ZERO, reverse=True)
    return {
        "as_of_date": latest_dt,
        "source_label": "国证指数官方权重",
        "rows": items,
    }


def fetch_index_constituents(
    provider: AKShareProvider,
    symbol: str,
    exchange: str | None = None,
) -> dict[str, Any] | None:
    """获取指数成分股官方权重（深证/创业板系优先国证，其余优先中证，双向容错回退）。"""
    ak = provider._get_ak()
    code = _normalize_code(symbol)
    prefer_cni = code.startswith("399") or (exchange or "").upper() == "SZSE"

    def _call_csindex() -> dict[str, Any] | None:
        raw = provider._breakers.execute(
            "csindex",
            lambda: _df_to_records(ak.index_stock_cons_weight_csindex(symbol=code)),
            provider=provider.provider_id,
            data_type="index_weight_csindex",
            asset_id=code,
        )
        return _parse_csindex_rows(raw)

    def _call_cni() -> dict[str, Any] | None:
        raw = provider._breakers.execute(
            "csindex",
            lambda: _df_to_records(ak.index_detail_cni(symbol=code)),
            provider=provider.provider_id,
            data_type="index_weight_cni",
            asset_id=code,
        )
        return _parse_cni_rows(raw)

    primary, fallback = (_call_cni, _call_csindex) if prefer_cni else (_call_csindex, _call_cni)
    last_err: Exception | None = None
    for caller in (primary, fallback):
        try:
            parsed = caller()
            if parsed is not None:
                return parsed
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            logger.debug("指数成分股通道尝试失败 %s: %s", code, exc)

    if last_err is not None and isinstance(last_err, UpstreamError):
        raise last_err
    return None
