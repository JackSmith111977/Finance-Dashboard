"""全市场行业板块热力图与板块内个股下钻聚合服务（内存分级缓存 + 多源回退）。"""

from __future__ import annotations

import logging
import threading
import time
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.schemas import DecimalStr, FreshnessMeta
from app.plugins.providers.intraday_cache import compute_cn_market_intraday_ttl
from app.plugins.providers.normalizers import (
    PCT_QUANT,
    PRICE_QUANT,
    ZERO,
    to_asset_id,
    to_decimal,
)

logger = logging.getLogger(__name__)

_CACHE_LOCK = threading.Lock()
_INDUSTRY_LIST_CACHE: tuple[float, list[IndustryHeatmapItem], datetime] | None = None
_BOARD_CONS_CACHE: dict[str, tuple[float, list[IndustryStockHeatmapItem], datetime]] = {}


class IndustryHeatmapItem(BaseModel):
    """全市场一级行业板块热力图节点。"""

    board_name: str
    change_pct: DecimalStr
    amount: DecimalStr
    up_count: int = 0
    down_count: int = 0
    lead_stock_name: str | None = None
    lead_change_pct: DecimalStr | None = None


class IndustryHeatmapResponse(BaseModel):
    """全市场行业板块热力图响应。"""

    items: list[IndustryHeatmapItem] = Field(default_factory=list)
    total: int = 0
    freshness: FreshnessMeta


class IndustryStockHeatmapItem(BaseModel):
    """行业下钻个股热力图节点。"""

    asset_id: str
    symbol: str
    name: str
    close: DecimalStr
    change_pct: DecimalStr
    amount: DecimalStr
    total_market_cap: DecimalStr | None = None
    turnover_rate: DecimalStr | None = None


class IndustryConstituentsHeatmapResponse(BaseModel):
    """指定行业板块成分股下钻热力图响应。"""

    board_name: str
    items: list[IndustryStockHeatmapItem] = Field(default_factory=list)
    total: int = 0
    freshness: FreshnessMeta


def _pick_col(row: dict[str, Any], candidates: tuple[str, ...]) -> Any:
    for key in candidates:
        if key in row and row[key] is not None:
            return row[key]
    return None


def _parse_pct_ratio(raw: Any) -> Decimal | None:
    val = to_decimal(raw)
    if val is None:
        return None
    # AKShare 行业与个股涨跌幅通常以百分数（如 2.35 表示 2.35%）返回，统一转为小数比例
    return (val / Decimal("100")).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)


def _fetch_industries_from_akshare() -> list[IndustryHeatmapItem]:
    import akshare as ak  # type: ignore[import-untyped]

    df = None
    try:
        df = ak.stock_board_industry_summary_ths()
    except Exception as exc:
        logger.warning("industry_heatmap_ths_failed: %s", exc)
        df = ak.stock_board_industry_name_em()

    if df is None or df.empty:
        return []

    items: list[IndustryHeatmapItem] = []
    for raw_row in df.to_dict(orient="records"):
        row = {str(k): v for k, v in raw_row.items()}
        name = str(_pick_col(row, ("板块", "板块名称")) or "").strip()
        if not name:
            continue
        pct = _parse_pct_ratio(_pick_col(row, ("涨跌幅",))) or ZERO
        raw_amount = to_decimal(_pick_col(row, ("总成交额", "成交额")))
        # 同花顺总成交额单位为“亿元”，东财为“元”
        if raw_amount is not None and "总成交额" in row:
            amount = (raw_amount * Decimal("100000000")).quantize(
                PRICE_QUANT, rounding=ROUND_HALF_UP
            )
        elif raw_amount is not None:
            amount = raw_amount.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        else:
            amount = ZERO

        up_raw = to_decimal(_pick_col(row, ("上涨家数",)))
        down_raw = to_decimal(_pick_col(row, ("下跌家数",)))
        lead_name_raw = _pick_col(row, ("领涨股", "领涨股票"))
        lead_pct = _parse_pct_ratio(_pick_col(row, ("领涨股-涨跌幅", "领涨股票-涨跌幅")))

        items.append(
            IndustryHeatmapItem(
                board_name=name,
                change_pct=pct,
                amount=amount if amount > ZERO else Decimal("100000000.0000"),
                up_count=int(up_raw) if up_raw is not None else 0,
                down_count=int(down_raw) if down_raw is not None else 0,
                lead_stock_name=str(lead_name_raw).strip() if lead_name_raw else None,
                lead_change_pct=lead_pct,
            )
        )
    return items


def _fetch_board_constituents_from_akshare(board_name: str) -> list[IndustryStockHeatmapItem]:
    import akshare as ak  # type: ignore[import-untyped]

    df = ak.stock_board_industry_cons_em(symbol=board_name)
    if df is None or df.empty:
        return []

    items: list[IndustryStockHeatmapItem] = []
    for raw_row in df.to_dict(orient="records"):
        row = {str(k): v for k, v in raw_row.items()}
        symbol = str(_pick_col(row, ("代码",)) or "").strip().zfill(6)
        name = str(_pick_col(row, ("名称",)) or "").strip()
        if not symbol or not name:
            continue
        close = to_decimal(_pick_col(row, ("最新价",)))
        if close is None or close <= ZERO:
            continue
        pct = _parse_pct_ratio(_pick_col(row, ("涨跌幅",))) or ZERO
        amount = to_decimal(_pick_col(row, ("成交额",))) or ZERO
        mv = to_decimal(_pick_col(row, ("总市值",)))
        turnover = _parse_pct_ratio(_pick_col(row, ("换手率",)))

        items.append(
            IndustryStockHeatmapItem(
                asset_id=to_asset_id(symbol, "STOCK"),
                symbol=symbol,
                name=name,
                close=close.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                change_pct=pct,
                amount=amount.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                total_market_cap=mv.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if mv else None,
                turnover_rate=turnover,
            )
        )
    return items


def get_industry_heatmap() -> IndustryHeatmapResponse:
    """获取全市场一级行业板块热力图快照（盘中 60s / 盘后 6h 内存缓存）。"""
    global _INDUSTRY_LIST_CACHE

    now_mono = time.monotonic()
    with _CACHE_LOCK:
        cached = _INDUSTRY_LIST_CACHE
    if cached is not None and cached[0] > now_mono:
        _, items, as_of_dt = cached
        return IndustryHeatmapResponse(
            items=items,
            total=len(items),
            freshness=FreshnessMeta(
                source_mode="INTRADAY_CACHE",
                as_of=as_of_dt.date(),
                as_of_time=as_of_dt,
                is_stale=False,
                sync_status="READY",
            ),
        )

    if not settings.enable_live_sync:
        return IndustryHeatmapResponse(
            items=[],
            total=0,
            freshness=FreshnessMeta(
                source_mode="EOD",
                as_of=datetime.now(UTC).date(),
                is_stale=False,
                sync_status="READY",
            ),
        )

    try:
        items = _fetch_industries_from_akshare()
        as_of_dt = datetime.now(UTC)
        ttl = compute_cn_market_intraday_ttl(as_of_dt)
        with _CACHE_LOCK:
            _INDUSTRY_LIST_CACHE = (time.monotonic() + ttl, items, as_of_dt)
        return IndustryHeatmapResponse(
            items=items,
            total=len(items),
            freshness=FreshnessMeta(
                source_mode="INTRADAY_CACHE",
                as_of=as_of_dt.date(),
                as_of_time=as_of_dt,
                is_stale=False,
                sync_status="READY",
            ),
        )
    except Exception as exc:
        logger.warning("industry_heatmap_fetch_failed: %s", exc)
        if cached is not None:
            _, items, as_of_dt = cached
            return IndustryHeatmapResponse(
                items=items,
                total=len(items),
                freshness=FreshnessMeta(
                    source_mode="STALE_FALLBACK",
                    as_of=as_of_dt.date(),
                    as_of_time=as_of_dt,
                    is_stale=True,
                    sync_status="DEFERRED",
                    retry_after_sec=60,
                ),
            )
        return IndustryHeatmapResponse(
            items=[],
            total=0,
            freshness=FreshnessMeta(
                source_mode="STALE_FALLBACK",
                as_of=None,
                is_stale=True,
                sync_status="DEFERRED",
                retry_after_sec=60,
            ),
        )


def get_industry_constituents_heatmap(board_name: str) -> IndustryConstituentsHeatmapResponse:
    """获取指定行业板块成分股下钻热力图快照（内存分级缓存）。"""
    clean_board = board_name.strip()
    now_mono = time.monotonic()
    with _CACHE_LOCK:
        cached = _BOARD_CONS_CACHE.get(clean_board)
    if cached is not None and cached[0] > now_mono:
        _, items, as_of_dt = cached
        return IndustryConstituentsHeatmapResponse(
            board_name=clean_board,
            items=items,
            total=len(items),
            freshness=FreshnessMeta(
                source_mode="INTRADAY_CACHE",
                as_of=as_of_dt.date(),
                as_of_time=as_of_dt,
                is_stale=False,
                sync_status="READY",
            ),
        )

    if not settings.enable_live_sync or not clean_board:
        return IndustryConstituentsHeatmapResponse(
            board_name=clean_board,
            items=[],
            total=0,
            freshness=FreshnessMeta(
                source_mode="EOD",
                as_of=datetime.now(UTC).date(),
                is_stale=False,
                sync_status="READY",
            ),
        )

    try:
        items = _fetch_board_constituents_from_akshare(clean_board)
        as_of_dt = datetime.now(UTC)
        ttl = compute_cn_market_intraday_ttl(as_of_dt)
        with _CACHE_LOCK:
            _BOARD_CONS_CACHE[clean_board] = (time.monotonic() + ttl, items, as_of_dt)
        return IndustryConstituentsHeatmapResponse(
            board_name=clean_board,
            items=items,
            total=len(items),
            freshness=FreshnessMeta(
                source_mode="INTRADAY_CACHE",
                as_of=as_of_dt.date(),
                as_of_time=as_of_dt,
                is_stale=False,
                sync_status="READY",
            ),
        )
    except Exception as exc:
        logger.warning("industry_constituents_fetch_failed (%s): %s", clean_board, exc)
        if cached is not None:
            _, items, as_of_dt = cached
            return IndustryConstituentsHeatmapResponse(
                board_name=clean_board,
                items=items,
                total=len(items),
                freshness=FreshnessMeta(
                    source_mode="STALE_FALLBACK",
                    as_of=as_of_dt.date(),
                    as_of_time=as_of_dt,
                    is_stale=True,
                    sync_status="DEFERRED",
                    retry_after_sec=60,
                ),
            )
        return IndustryConstituentsHeatmapResponse(
            board_name=clean_board,
            items=[],
            total=0,
            freshness=FreshnessMeta(
                source_mode="STALE_FALLBACK",
                as_of=None,
                is_stale=True,
                sync_status="DEFERRED",
                retry_after_sec=60,
            ),
        )
