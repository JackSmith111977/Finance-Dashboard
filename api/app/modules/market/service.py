"""大盘概览、复权 K 线重采样与分时缓冲查询业务逻辑层。"""

from __future__ import annotations

import threading
from collections import OrderedDict
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal, cast

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.exceptions import NotFoundError, ValidationAppError
from app.core.resilience import UpstreamError
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset, SyncState
from app.modules.market.helpers import (
    asset_orm_to_summary,
    daily_quote_orm_to_dto,
    daily_quote_orm_to_record,
    daily_quote_record_to_dto,
    extract_latest_day_intraday_bars,
    synthesize_virtual_today_from_spot,
    synthesize_virtual_today_record,
)
from app.modules.market.kline_engine import (
    AdjustMode,
    KlinePeriod,
    adjust_daily_quotes,
    resample_kline_bars,
)
from app.modules.market.models import DailyQuote
from app.modules.market.schemas import (
    AssetIntradayResponse,
    AssetKlineResponse,
    IntradayBarItem,
    KlineBarItem,
    MarketBreadthDTO,
    MarketOverviewIndexItem,
    MarketOverviewResponse,
)
from app.modules.sync.executor import (
    STALE_RUNNING_TIMEOUT_SEC,
    AssetTypeLiteral,
    evaluate_daily_sync_need,
    get_l2_cooldown_remaining_sec,
    probe_market_latest_trade_date,
    schedule_asset_daily_sync,
    singleflight,
    sync_asset_valuation,
    warmup_batch_spot_cache,
    warmup_intraday_cache,
)
from app.plugins.providers import (
    MARKET_OVERVIEW_CACHE_KEY,
    akshare_provider,
    intraday_cache,
)
from app.plugins.providers.normalizers import PCT_QUANT, PRICE_QUANT, to_decimal

DEFAULT_OVERVIEW_ASSET_IDS: tuple[str, ...] = (
    "000001.SSE",
    "399001.SZSE",
    "399006.SZSE",
    "000300.SSE",
    "000905.SSE",
)
DEFAULT_OVERVIEW_SYMBOLS: tuple[str, ...] = ("000001", "399001", "399006", "000300", "000905")
ZERO = Decimal("0")


class _KlineLRUCache:
    """按库连接与数据指纹隔离的线程安全 K 线内存 LRU 缓存。"""

    def __init__(self, max_entries: int = 64) -> None:
        self._max_entries = max_entries
        self._lock = threading.RLock()
        self._cache: OrderedDict[tuple[Any, ...], AssetKlineResponse] = OrderedDict()

    def get(self, key: tuple[Any, ...]) -> AssetKlineResponse | None:
        with self._lock:
            entry = self._cache.get(key)
            if entry is None:
                return None
            self._cache.move_to_end(key)
            return entry

    def set(self, key: tuple[Any, ...], value: AssetKlineResponse) -> None:
        with self._lock:
            self._cache[key] = value
            self._cache.move_to_end(key)
            while len(self._cache) > self._max_entries:
                self._cache.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()


_kline_lru_cache = _KlineLRUCache(max_entries=64)


def clear_kline_cache() -> None:
    """清空内存 K 线响应缓存（供测试与显式运维复位调用）。"""
    _kline_lru_cache.clear()


def get_market_overview(
    db: Session,
    *,
    asset_ids: list[str] | None = None,
) -> MarketOverviewResponse:
    """聚合全市场最近交易日成交额、涨平跌家数及核心指数分时快照。"""
    latest_date: date | None = db.scalar(select(func.max(DailyQuote.trade_date)))

    total_amount = ZERO
    up_count = 0
    flat_count = 0
    down_count = 0
    limit_up_count = 0
    limit_down_count = 0
    activity_pct: Decimal | None = None
    has_pending_overview = False
    is_overview_stale = False

    cached_overview = intraday_cache.get(MARKET_OVERVIEW_CACHE_KEY)
    if cached_overview is None and settings.enable_live_sync:

        def _warmup_overview() -> None:
            if intraday_cache.get(MARKET_OVERVIEW_CACHE_KEY) is not None:
                return
            try:
                akshare_provider.fetch_market_overview_snapshot(use_cache=True)
            except Exception:  # noqa: BLE001
                intraday_cache.set(MARKET_OVERVIEW_CACHE_KEY, [{"failed": True}], ttl_sec=15)

        singleflight.submit_and_wait(
            ("CN_MARKET", "OVERVIEW_SNAPSHOT"),
            _warmup_overview,
            timeout_sec=4.5,
        )
        cached_overview = intraday_cache.get(MARKET_OVERVIEW_CACHE_KEY)

    overview_snapshot = cached_overview[0] if cached_overview else None
    if overview_snapshot is not None and not overview_snapshot.get("failed"):
        if overview_snapshot.get("breadth_stale") or overview_snapshot.get("breadth_unavailable"):
            is_overview_stale = True
        if overview_snapshot.get("up_count") is not None:
            up_count = int(overview_snapshot["up_count"])
        if overview_snapshot.get("flat_count") is not None:
            flat_count = int(overview_snapshot["flat_count"])
        if overview_snapshot.get("down_count") is not None:
            down_count = int(overview_snapshot["down_count"])
        if overview_snapshot.get("limit_up_count") is not None:
            limit_up_count = int(overview_snapshot["limit_up_count"])
        if overview_snapshot.get("limit_down_count") is not None:
            limit_down_count = int(overview_snapshot["limit_down_count"])
        if overview_snapshot.get("activity_pct") is not None:
            activity_pct = to_decimal(overview_snapshot["activity_pct"])
        if overview_snapshot.get("total_amount") is not None:
            total_amount = Decimal(str(overview_snapshot["total_amount"]))
        as_of_raw = overview_snapshot.get("as_of_date")
        if as_of_raw:
            try:
                snap_dt = date.fromisoformat(str(as_of_raw)[:10])
                if latest_date is None or snap_dt > latest_date:
                    latest_date = snap_dt
            except ValueError:
                pass
    elif settings.enable_live_sync:
        # 实时模式下若仍在并发拉取中保持 SYNCING；若拉取明确失败标记 is_stale 供前端展示异常与重试
        if overview_snapshot is None:
            has_pending_overview = True
        else:
            is_overview_stale = True
    elif latest_date is not None:
        breadth_rows = db.execute(
            select(
                DailyQuote.close,
                DailyQuote.prev_close,
                DailyQuote.change_pct,
                DailyQuote.amount,
                Asset.asset_type,
            )
            .join(Asset, Asset.asset_id == DailyQuote.asset_id)
            .where(DailyQuote.trade_date == latest_date)
        ).all()

        non_index_rows = [r for r in breadth_rows if r.asset_type != "INDEX"]
        stat_rows = non_index_rows if non_index_rows else breadth_rows

        for close_px, prev_close_px, change_pct, amount, _ in stat_rows:
            if amount is not None:
                total_amount += amount
            pct = change_pct
            if pct is None and prev_close_px is not None and prev_close_px > ZERO:
                pct = close_px - prev_close_px
            if pct is None or pct == ZERO:
                flat_count += 1
            elif pct > ZERO:
                up_count += 1
            else:
                down_count += 1

    target_ids = list(asset_ids[:5]) if asset_ids else list(DEFAULT_OVERVIEW_ASSET_IDS)
    matched_assets = list(db.scalars(select(Asset).where(Asset.asset_id.in_(target_ids))).all())
    if not asset_ids and not matched_assets:
        matched_assets = list(
            db.scalars(
                select(Asset)
                .where(Asset.asset_type == "INDEX", Asset.symbol.in_(DEFAULT_OVERVIEW_SYMBOLS))
                .limit(5)
            ).all()
        )

    asset_map = {a.asset_id: a for a in matched_assets}
    ordered_assets = [asset_map[aid] for aid in target_ids if aid in asset_map]
    if not ordered_assets:
        ordered_assets = matched_assets[:5]

    indices_out: list[MarketOverviewIndexItem] = []
    has_sparkline = False
    has_virtual_today = False
    has_pending_intraday = False
    latest_as_of_time: datetime | None = None

    now = datetime.now(UTC)
    ordered_ids = [a.asset_id for a in ordered_assets]
    latest_market_date: date | None = (
        probe_market_latest_trade_date(akshare_provider)
        if settings.enable_live_sync and ordered_ids
        else None
    )
    sync_state_map: dict[str, SyncState] = (
        {
            s.target_key: s
            for s in db.scalars(
                select(SyncState).where(
                    SyncState.target_key.in_(ordered_ids),
                    SyncState.data_type == "DAILY_QUOTE",
                )
            ).all()
        }
        if settings.enable_live_sync and ordered_ids
        else {}
    )
    recent_quotes_by_asset: dict[str, list[DailyQuote]] = {aid: [] for aid in ordered_ids}
    if ordered_ids:
        ranked_sq = (
            select(
                DailyQuote.asset_id.label("dq_asset_id"),
                DailyQuote.trade_date.label("dq_trade_date"),
                func.row_number()
                .over(
                    partition_by=DailyQuote.asset_id,
                    order_by=DailyQuote.trade_date.desc(),
                )
                .label("rn"),
            )
            .where(DailyQuote.asset_id.in_(ordered_ids))
            .subquery()
        )
        for q in db.scalars(
            select(DailyQuote)
            .join(
                ranked_sq,
                (DailyQuote.asset_id == ranked_sq.c.dq_asset_id)
                & (DailyQuote.trade_date == ranked_sq.c.dq_trade_date),
            )
            .where(ranked_sq.c.rn <= 2)
            .order_by(DailyQuote.asset_id.asc(), DailyQuote.trade_date.desc())
        ).all():
            recent_quotes_by_asset[q.asset_id].append(q)

    spot_map: dict[str, dict[str, Any]] = {}
    if settings.enable_live_sync and ordered_ids:
        spot_map = warmup_batch_spot_cache(
            [(aid, "INDEX") for aid in ordered_ids],
            wait_timeout_sec=2.5,
        )
    else:
        for aid in ordered_ids:
            cached_spot = intraday_cache.get(f"SPOT:{aid}")
            if cached_spot:
                spot_map[aid] = dict(cached_spot[0])

    for asset in ordered_assets:
        recent_quotes = recent_quotes_by_asset.get(asset.asset_id, [])
        latest_quote = recent_quotes[0] if recent_quotes else None
        prev_quote = recent_quotes[1] if len(recent_quotes) >= 2 else None
        quote_dto = (
            daily_quote_orm_to_dto(latest_quote, prev_quote=prev_quote)
            if latest_quote is not None
            else None
        )

        if settings.enable_live_sync:
            idx_state = sync_state_map.get(asset.asset_id)
            if (
                evaluate_daily_sync_need(
                    asset.asset_id,
                    latest_quote_date=latest_quote.trade_date if latest_quote is not None else None,
                    latest_market_date=latest_market_date,
                    state=idx_state,
                    now=now,
                )
                == "SHOULD_SYNC"
            ):
                schedule_asset_daily_sync(asset.asset_id)

        cache_key = f"{asset.asset_id}:INDEX"
        cached_bars_opt = intraday_cache.get(cache_key)
        if cached_bars_opt is None and settings.enable_live_sync:
            has_pending_intraday = True
            pre_close_val = (
                (quote_dto.prev_close or quote_dto.close) if quote_dto is not None else None
            )
            warmup_intraday_cache(
                asset.asset_id,
                asset_type="INDEX",
                pre_close=pre_close_val,
                wait_timeout_sec=None,
            )

        virtual_today = synthesize_virtual_today_from_spot(
            spot_map.get(asset.asset_id), latest_quote
        ) or synthesize_virtual_today_record(cached_bars_opt, latest_quote)
        if virtual_today is not None:
            virtual_rec, bar_utc = virtual_today
            quote_dto = daily_quote_record_to_dto(virtual_rec)
            has_virtual_today = True
            if latest_date is None or virtual_rec.trade_date > latest_date:
                latest_date = virtual_rec.trade_date
            if bar_utc is not None and (latest_as_of_time is None or bar_utc > latest_as_of_time):
                latest_as_of_time = bar_utc

        today_bars = extract_latest_day_intraday_bars(cached_bars_opt)
        sparkline = [Decimal(str(b["price"])) for b in today_bars if b.get("price") is not None]
        if sparkline:
            has_sparkline = True
        indices_out.append(
            MarketOverviewIndexItem(
                asset=asset_orm_to_summary(asset),
                quote=quote_dto,
                sparkline=sparkline,
            )
        )

    source_mode = "INTRADAY_CACHE" if (has_virtual_today or has_sparkline) else "EOD"
    freshness = (
        FreshnessMeta(
            source_mode=source_mode,
            as_of=latest_date,
            as_of_time=latest_as_of_time,
            is_stale=False,
            sync_status="SYNCING",
            retry_after_sec=2,
        )
        if (
            has_pending_overview
            or has_pending_intraday
            or (latest_date is None and not has_sparkline)
        )
        else FreshnessMeta(
            source_mode=source_mode,
            as_of=latest_date,
            as_of_time=latest_as_of_time,
            is_stale=is_overview_stale,
            sync_status="READY",
        )
    )

    # 推导前一交易日两市（上证 + 深证成指）成交额之和，用于计算放缩量对比
    prev_total_amount: Decimal | None = None
    ref_trade_date = latest_date
    if ref_trade_date is not None:
        prev_rows = db.execute(
            select(DailyQuote.trade_date, DailyQuote.asset_id, DailyQuote.amount)
            .where(
                DailyQuote.asset_id.in_(("000001.SSE", "399001.SZSE")),
                DailyQuote.trade_date < ref_trade_date,
                DailyQuote.amount.is_not(None),
            )
            .order_by(DailyQuote.trade_date.desc())
            .limit(20)
        ).all()
        by_day: dict[date, dict[str, Decimal]] = {}
        for row_dt, row_aid, row_amt in prev_rows:
            if row_amt is not None:
                by_day.setdefault(row_dt, {})[row_aid] = row_amt
        for day_dt in sorted(by_day.keys(), reverse=True):
            pair = by_day[day_dt]
            if "000001.SSE" in pair and "399001.SZSE" in pair:
                prev_total_amount = (pair["000001.SSE"] + pair["399001.SZSE"]).quantize(
                    PRICE_QUANT, rounding=ROUND_HALF_UP
                )
                break

    if (
        prev_total_amount is None
        and overview_snapshot is not None
        and not overview_snapshot.get("failed")
        and overview_snapshot.get("prev_total_amount") is not None
    ):
        prev_total_amount = to_decimal(overview_snapshot.get("prev_total_amount"))

    amount_delta: Decimal | None = None
    amount_delta_pct: Decimal | None = None
    if total_amount > ZERO and prev_total_amount is not None and prev_total_amount > ZERO:
        amount_delta = (total_amount - prev_total_amount).quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
        amount_delta_pct = (amount_delta / prev_total_amount).quantize(
            PCT_QUANT, rounding=ROUND_HALF_UP
        )

    return MarketOverviewResponse(
        total_amount=total_amount,
        prev_total_amount=prev_total_amount,
        amount_delta=amount_delta,
        amount_delta_pct=amount_delta_pct,
        breadth=MarketBreadthDTO(
            up_count=up_count,
            flat_count=flat_count,
            down_count=down_count,
            limit_up_count=limit_up_count,
            limit_down_count=limit_down_count,
            activity_pct=activity_pct,
        ),
        indices=indices_out,
        freshness=freshness,
    )


def get_asset_kline(
    db: Session,
    *,
    asset_id: str,
    period: KlinePeriod = "1D",
    adjust: AdjustMode = "qfq",
    start_date: date | None = None,
    end_date: date | None = None,
    include_valuation: bool = False,
    include_intraday: bool = True,
) -> AssetKlineResponse:
    """获取单标的复权及重采样 K 线（严格以全局最新日线因子作为 qfq 锚点，盘中融合虚拟当日柱）。"""
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    fp_row = db.execute(
        select(
            func.count(DailyQuote.trade_date),
            func.max(DailyQuote.trade_date),
            func.count(DailyQuote.pe_ttm),
            func.count(DailyQuote.pb),
            func.coalesce(func.sum(DailyQuote.adj_factor), ZERO),
        ).where(DailyQuote.asset_id == asset_id)
    ).one()
    row_count = int(fp_row[0] or 0)
    pe_count = int(fp_row[2] or 0)
    pb_count = int(fp_row[3] or 0)
    if row_count == 0:
        return AssetKlineResponse(
            asset_id=asset_id,
            period=period,
            adjust=adjust,
            bars=[],
            freshness=FreshnessMeta(
                source_mode="EOD",
                as_of=None,
                is_stale=False,
                sync_status="SYNCING",
                retry_after_sec=3,
            ),
        )

    effective_valuation = include_valuation and period == "1D"
    valuation_syncing = False
    if effective_valuation and asset.asset_type in {"STOCK", "INDEX"}:
        missing_valuation = pe_count == 0 and pb_count == 0
        in_flight = singleflight.is_in_flight(
            (asset_id, "DAILY_QUOTE")
        ) or singleflight.is_in_flight((asset_id, "VALUATION"))
        if in_flight and missing_valuation:
            valuation_syncing = True
        elif missing_valuation and settings.enable_live_sync:
            now_utc = datetime.now(UTC)
            val_state = db.get(SyncState, (asset_id, "VALUATION"))
            val_running_fresh = (
                val_state is not None
                and val_state.status == "RUNNING"
                and val_state.last_attempt_at is not None
                and (
                    now_utc
                    - (
                        val_state.last_attempt_at.replace(tzinfo=UTC)
                        if val_state.last_attempt_at.tzinfo is None
                        else val_state.last_attempt_at
                    )
                ).total_seconds()
                < STALE_RUNNING_TIMEOUT_SEC
            )
            if val_running_fresh:
                valuation_syncing = True
            elif get_l2_cooldown_remaining_sec(val_state, now_utc) == 0 and (
                val_state is None or val_state.status != "SUCCESS"
            ):

                def _bg_val_sync() -> None:
                    with SessionLocal() as bg_db:
                        sync_asset_valuation(bg_db, akshare_provider, asset_id, force=False)

                singleflight.submit_dedup((asset_id, "VALUATION"), _bg_val_sync)
                valuation_syncing = True

    virtual_today = None
    if include_intraday and asset.asset_type in {"STOCK", "ETF", "INDEX"}:
        latest_db_quote = db.scalar(
            select(DailyQuote)
            .where(DailyQuote.asset_id == asset_id)
            .order_by(DailyQuote.trade_date.desc())
            .limit(1)
        )
        typed_atype = cast(AssetTypeLiteral, asset.asset_type)
        cached_spot = intraday_cache.get(f"SPOT:{asset_id}")
        spot_data: dict[str, Any] | None = dict(cached_spot[0]) if cached_spot else None
        cached_intraday = intraday_cache.get(f"{asset_id}:{asset.asset_type}")

        if spot_data is None and settings.enable_live_sync:
            spots = warmup_batch_spot_cache(
                [(asset_id, typed_atype)],
                wait_timeout_sec=2.0,
            )
            spot_data = spots.get(asset_id)
        if spot_data is None and cached_intraday is None and settings.enable_live_sync:
            pre_close_val = (
                (latest_db_quote.prev_close or latest_db_quote.close)
                if latest_db_quote is not None
                else None
            )
            cached_intraday = warmup_intraday_cache(
                asset_id,
                asset_type=typed_atype,
                pre_close=pre_close_val,
                wait_timeout_sec=2.5,
            )

        virtual_today = synthesize_virtual_today_from_spot(
            spot_data, latest_db_quote
        ) or synthesize_virtual_today_record(cached_intraday, latest_db_quote)

    virtual_fp = (
        (
            virtual_today[0].trade_date,
            str(virtual_today[0].close),
            str(virtual_today[0].volume),
        )
        if virtual_today is not None
        else None
    )

    cache_key = (
        id(db.get_bind()),
        asset_id,
        period,
        adjust,
        start_date,
        end_date,
        include_valuation and period == "1D",
        row_count,
        fp_row[1],
        int(fp_row[2] or 0),
        int(fp_row[3] or 0),
        str(fp_row[4]),
        virtual_fp,
    )
    cached_resp = None if valuation_syncing else _kline_lru_cache.get(cache_key)
    if cached_resp is not None:
        return cached_resp

    all_quotes = list(
        db.scalars(
            select(DailyQuote)
            .where(DailyQuote.asset_id == asset_id)
            .order_by(DailyQuote.trade_date.asc())
        ).all()
    )

    anchor_factor = all_quotes[-1].adj_factor
    filtered_quotes = [
        q
        for q in all_quotes
        if (start_date is None or q.trade_date >= start_date)
        and (end_date is None or q.trade_date <= end_date)
    ]
    records = [daily_quote_orm_to_record(q) for q in filtered_quotes]
    if virtual_today is not None:
        v_rec = virtual_today[0]
        if (start_date is None or v_rec.trade_date >= start_date) and (
            end_date is None or v_rec.trade_date <= end_date
        ):
            records.append(v_rec)

    adjusted = adjust_daily_quotes(records, adjust, anchor_adj_factor=anchor_factor)
    bars_dto = resample_kline_bars(adjusted, period, include_valuation=effective_valuation)

    bars_out = [
        KlineBarItem(
            trade_date=b.trade_date,
            open=b.open,
            high=b.high,
            low=b.low,
            close=b.close,
            prev_close=b.pre_close,
            change_pct=b.pct_change,
            volume=b.volume,
            amount=b.amount,
            turnover_rate=b.turnover_rate,
            pe_ttm=b.pe_ttm if effective_valuation else None,
            pb=b.pb if effective_valuation else None,
            ps_ttm=b.ps_ttm if effective_valuation else None,
            total_market_cap=b.total_mv if effective_valuation else None,
        )
        for b in bars_dto
    ]

    as_of_date = (
        virtual_today[0].trade_date if virtual_today is not None else all_quotes[-1].trade_date
    )
    response = AssetKlineResponse(
        asset_id=asset_id,
        period=period,
        adjust=adjust,
        bars=bars_out,
        freshness=FreshnessMeta(
            source_mode="INTRADAY_CACHE" if virtual_today is not None else "EOD",
            as_of=as_of_date,
            as_of_time=virtual_today[1] if virtual_today is not None else None,
            is_stale=False,
            sync_status="SYNCING" if valuation_syncing else "READY",
            retry_after_sec=3 if valuation_syncing else None,
        ),
    )
    if not valuation_syncing:
        _kline_lru_cache.set(cache_key, response)
    return response


def _aggregate_intraday_buckets(
    raw_bars: list[dict[str, Any]],
    period: int,
    *,
    is_index: bool,
) -> list[IntradayBarItem]:
    if period == 1:
        items: list[IntradayBarItem] = []
        for bar in raw_bars:
            px = Decimal(str(bar["price"]))
            avg_raw = bar.get("avg_price")
            items.append(
                IntradayBarItem(
                    bar_time=str(bar["timestamp"]),
                    open=px,
                    high=px,
                    low=px,
                    close=px,
                    volume=Decimal(str(bar["volume"])) if bar.get("volume") is not None else None,
                    amount=Decimal(str(bar["amount"])) if bar.get("amount") is not None else None,
                    avg_price=(None if is_index or avg_raw is None else Decimal(str(avg_raw))),
                )
            )
        return items

    buckets: list[IntradayBarItem] = []
    for i in range(0, len(raw_bars), period):
        chunk = raw_bars[i : i + period]
        prices = [Decimal(str(b["price"])) for b in chunk]
        vols = [Decimal(str(b["volume"])) for b in chunk if b.get("volume") is not None]
        amts = [Decimal(str(b["amount"])) for b in chunk if b.get("amount") is not None]
        buckets.append(
            IntradayBarItem(
                bar_time=str(chunk[-1]["timestamp"]),
                open=prices[0],
                high=max(prices),
                low=min(prices),
                close=prices[-1],
                volume=sum(vols, ZERO) if vols else None,
                amount=sum(amts, ZERO) if amts else None,
                avg_price=None,
            )
        )
    return buckets


def _filter_intraday_by_range(
    raw_bars: list[dict[str, Any]],
    range_mode: Literal["1D", "5D"],
    period: int,
) -> list[dict[str, Any]]:
    """按请求区间裁切分时缓存：1D 取最新交易日，5D 取最近 5 个交易日，分钟 K 线保留多日序列。"""
    if not raw_bars or period != 1:
        return raw_bars

    def _extract_day(item: dict[str, Any]) -> str | None:
        ts = str(item.get("timestamp") or item.get("bar_time") or "").strip()
        if len(ts) >= 10 and ts[4] == "-" and ts[7] == "-":
            return ts[:10]
        return None

    ordered_days: list[str] = []
    seen_days: set[str] = set()
    for bar in raw_bars:
        day = _extract_day(bar)
        if day is not None and day not in seen_days:
            seen_days.add(day)
            ordered_days.append(day)

    if not ordered_days:
        return raw_bars

    keep_days = {ordered_days[-1]} if range_mode == "1D" else set(ordered_days[-5:])
    return [bar for bar in raw_bars if (_extract_day(bar) in keep_days)]


def get_asset_intraday(
    db: Session,
    *,
    asset_id: str,
    range_mode: Literal["1D", "5D"] = "1D",
    period: int = 1,
) -> AssetIntradayResponse:
    """获取单标的分时缓存序列及 VWAP 均价线。"""
    if period not in {1, 5, 15, 30, 60}:
        raise ValidationAppError(
            "INVALID_FILTER_OP",
            f"不支持的分时分钟周期：{period}",
            detail={"period": period, "allowed": [1, 5, 15, 30, 60]},
        )
    if range_mode == "5D" and period != 1:
        raise ValidationAppError(
            "INVALID_FILTER_OP",
            "5 日分时仅支持 1 分钟周期",
            detail={"range": range_mode, "period": period},
        )

    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    latest_quote = db.scalar(
        select(DailyQuote)
        .where(DailyQuote.asset_id == asset_id)
        .order_by(DailyQuote.trade_date.desc())
        .limit(1)
    )
    prev_close = latest_quote.close if latest_quote else None
    cached_bars = intraday_cache.get(f"{asset_id}:{asset.asset_type}")
    is_stale = False
    sync_status: Literal["READY", "SYNCING", "DEFERRED"] = "READY"
    retry_after_sec: int | None = None

    if (
        cached_bars is None
        and settings.enable_live_sync
        and asset.asset_type in {"STOCK", "ETF", "INDEX"}
    ):
        try:
            cached_bars = akshare_provider.fetch_intraday(
                asset_id,
                asset_type=cast(Literal["STOCK", "ETF", "INDEX"], asset.asset_type),
                pre_close=prev_close,
            )
        except (UpstreamError, Exception):  # noqa: BLE001
            cached_bars = []
            is_stale = True
            sync_status = "DEFERRED"
            retry_after_sec = 60

    filtered_bars = _filter_intraday_by_range(cached_bars or [], range_mode, period)
    bars_out = _aggregate_intraday_buckets(
        filtered_bars,
        period,
        is_index=(asset.asset_type == "INDEX"),
    )
    if bars_out and latest_quote is not None:
        last_bar_day = bars_out[-1].bar_time[:10]
        if (
            len(last_bar_day) == 10
            and last_bar_day == latest_quote.trade_date.isoformat()
            and latest_quote.prev_close is not None
            and latest_quote.prev_close > ZERO
        ):
            prev_close = latest_quote.prev_close
    return AssetIntradayResponse(
        asset_id=asset_id,
        range=range_mode,
        period=period,
        prev_close=prev_close,
        bars=bars_out,
        freshness=FreshnessMeta(
            source_mode="STALE_FALLBACK" if is_stale else "INTRADAY_CACHE",
            as_of=latest_quote.trade_date if latest_quote else None,
            is_stale=is_stale,
            sync_status=sync_status,
            retry_after_sec=retry_after_sec,
        ),
    )
