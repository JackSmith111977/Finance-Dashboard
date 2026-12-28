"""AKShare 增量/全量落库执行器、Singleflight 单飞锁与除权因子修复引擎。"""

from __future__ import annotations

import logging
import math
import threading
import time
from collections.abc import Callable, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal, cast

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.database import SessionLocal
from app.core.logging import log_event
from app.core.resilience import UpstreamError, compute_l2_backoff_seconds
from app.modules.assets.models import Asset, SyncState
from app.modules.market.helpers import DEFAULT_USER_ID
from app.modules.market.kline_engine import DailyQuoteRecord
from app.modules.market.models import DailyQuote
from app.modules.watchlist.models import TradeRecord, UserAssetMeta, WatchlistItem
from app.plugins.providers import (
    AKShareProvider,
    akshare_provider,
    compute_adj_aware_prev_close_and_pct,
    derive_missing_daily_changes,
    intraday_cache,
)

logger = logging.getLogger("app.sync.executor")

AssetTypeLiteral = Literal["STOCK", "ETF", "INDEX"]
CORE_OVERVIEW_INDEX_IDS: tuple[str, ...] = (
    "000001.SSE",
    "399001.SZSE",
    "399006.SZSE",
    "000300.SSE",
    "000905.SSE",
)
DEFAULT_HISTORY_START = "2005-01-01"
ONE = Decimal("1.000000")
ADJ_EPSILON = Decimal("0.000001")


_FAST_TASK_TYPES: frozenset[str] = frozenset({"INTRADAY", "OVERVIEW_SNAPSHOT", "BATCH_SPOT"})


class SingleflightCoordinator:
    """按 (target_key, data_type) 去重并发请求，并将轻量实时池与重同步池隔离调度。"""

    def __init__(
        self,
        *,
        max_workers: int = 8,
        heavy_workers: int = 6,
    ) -> None:
        self._lock = threading.RLock()
        self._in_flight: dict[tuple[str, str], Future[Any]] = {}
        self._fast_executor = ThreadPoolExecutor(
            max_workers=max_workers,
            thread_name_prefix="sync-fast",
        )
        self._heavy_executor = ThreadPoolExecutor(
            max_workers=heavy_workers,
            thread_name_prefix="sync-heavy",
        )

    def submit_dedup(
        self,
        key: tuple[str, str],
        fn: Callable[[], Any],
    ) -> Future[Any]:
        """若同 key 正在执行则复用既有 Future，否则按轻/重任务分发对应线程池。"""
        with self._lock:
            existing = self._in_flight.get(key)
            if existing is not None and not existing.done():
                return existing

            pool = self._fast_executor if key[1] in _FAST_TASK_TYPES else self._heavy_executor
            fut = pool.submit(fn)
            self._in_flight[key] = fut

        def _cleanup(done_fut: Future[Any]) -> None:
            with self._lock:
                if self._in_flight.get(key) is done_fut:
                    self._in_flight.pop(key, None)

        # 在释放 _lock 后注册完成回调，避免任务微秒级结束时同步触发回调造成重入锁风险
        fut.add_done_callback(_cleanup)
        return fut

    def is_in_flight(self, key: tuple[str, str]) -> bool:
        """检查指定 (target_key, data_type) 任务当前是否仍在内存中执行。"""
        with self._lock:
            existing = self._in_flight.get(key)
            return existing is not None and not existing.done()

    def submit_and_wait(
        self,
        key: tuple[str, str],
        fn: Callable[[], Any],
        *,
        timeout_sec: float = 4.5,
    ) -> bool:
        """短等指定秒数；超时不取消后台任务并返回 False 供转入 SYNCING。"""
        fut = self.submit_dedup(key, fn)
        try:
            fut.result(timeout=timeout_sec)
            return True
        except TimeoutError:
            return False
        except Exception:  # noqa: BLE001
            return False


singleflight = SingleflightCoordinator()

_latest_date_lock = threading.Lock()
_probe_fetch_lock = threading.Lock()
_cached_latest_trade_date: tuple[date, float] | None = None
_PROBE_TTL_SEC = 15 * 60


def probe_market_latest_trade_date(
    provider: AKShareProvider = akshare_provider,
    *,
    force_refresh: bool = False,
) -> date | None:
    """轻量探测上证指数最近 10 日行情以获得市场最新交易日（TTL 15 分钟，带防惊群双重加锁）。"""
    global _cached_latest_trade_date
    now_mono = time.monotonic()
    with _latest_date_lock:
        if (
            not force_refresh
            and _cached_latest_trade_date is not None
            and (now_mono - _cached_latest_trade_date[1]) < _PROBE_TTL_SEC
        ):
            return _cached_latest_trade_date[0]

    with _probe_fetch_lock:
        now_mono = time.monotonic()
        with _latest_date_lock:
            if (
                not force_refresh
                and _cached_latest_trade_date is not None
                and (now_mono - _cached_latest_trade_date[1]) < _PROBE_TTL_SEC
            ):
                return _cached_latest_trade_date[0]

        today = date.today()
        start = (today - timedelta(days=15)).isoformat()
        try:
            rows = provider.fetch_daily_quote_records(
                "000001.SSE",
                start,
                today.isoformat(),
                asset_type="INDEX",
            )
        except Exception as exc:  # noqa: BLE001
            log_event(
                logger,
                logging.WARNING,
                "sync.probe.failed",
                f"探测最新交易日失败，跳过水位过滤: {exc}",
            )
            return None

        if not rows:
            return None
        latest = max(r.trade_date for r in rows)
        with _latest_date_lock:
            _cached_latest_trade_date = (latest, time.monotonic())
        return latest


def get_l2_cooldown_remaining_sec(
    state: SyncState | None,
    now: datetime,
    *,
    force: bool = False,
) -> int:
    """计算 L2 失败退避剩余冷却秒数；未失败或已过冷却期时返回 0。"""
    if force or state is None or state.status != "FAILED" or state.last_attempt_at is None:
        return 0
    last_attempt = state.last_attempt_at
    if last_attempt.tzinfo is None:
        last_attempt = last_attempt.replace(tzinfo=UTC)
    backoff = compute_l2_backoff_seconds(state.retry_count)
    elapsed = (now - last_attempt).total_seconds()
    if elapsed >= backoff:
        return 0
    return max(1, math.ceil(backoff - elapsed))


DAILY_STALE_RECHECK_COOLDOWN_SEC = 300
STALE_RUNNING_TIMEOUT_SEC = 180
DailySyncDecision = Literal["RUNNING", "SHOULD_SYNC", "UP_TO_DATE", "COOLDOWN"]


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


def evaluate_daily_sync_need(
    asset_id: str,
    *,
    latest_quote_date: date | None,
    latest_market_date: date | None,
    state: SyncState | None,
    now: datetime,
    coordinator: SingleflightCoordinator = singleflight,
    stale_recheck_cooldown_sec: int = DAILY_STALE_RECHECK_COOLDOWN_SEC,
    running_timeout_sec: int = STALE_RUNNING_TIMEOUT_SEC,
) -> DailySyncDecision:
    """统一评估滞后日线是否需要后台补齐，防止 ETF 延迟/停牌与僵尸 RUNNING 陷入 SYNCING 死循环。"""
    now_utc = _ensure_utc(now)

    in_flight = coordinator.is_in_flight((asset_id, "DAILY_QUOTE"))
    db_running_fresh = False
    if state is not None and state.status == "RUNNING" and state.last_attempt_at is not None:
        last_attempt_utc = _ensure_utc(state.last_attempt_at)
        db_running_fresh = (now_utc - last_attempt_utc).total_seconds() < running_timeout_sec

    if in_flight or db_running_fresh:
        return "RUNNING"

    is_stale = (latest_quote_date is None) or (
        latest_market_date is not None and latest_quote_date < latest_market_date
    )
    if not is_stale:
        return "UP_TO_DATE"

    if get_l2_cooldown_remaining_sec(state, now_utc) > 0:
        return "COOLDOWN"

    if state is not None and state.status == "SUCCESS":
        checked_at = state.last_success_at or state.last_attempt_at
        if checked_at is not None:
            checked_at_utc = _ensure_utc(checked_at)
            if (now_utc - checked_at_utc).total_seconds() < stale_recheck_cooldown_sec:
                return "COOLDOWN"

    return "SHOULD_SYNC"


def _is_in_l2_cooldown(state: SyncState | None, now: datetime, *, force: bool) -> bool:
    return get_l2_cooldown_remaining_sec(state, now, force=force) > 0


def _upsert_sync_state(
    db: Session,
    target_key: str,
    data_type: str,
    *,
    provider_id: str,
    status: str,
    retry_count: int | None = None,
    watermark_date: date | None = None,
    last_attempt_at: datetime | None = None,
    last_success_at: datetime | None = None,
    error_message: str | None = None,
) -> SyncState:
    state = db.get(SyncState, (target_key, data_type))
    if state is None:
        state = SyncState(
            target_key=target_key,
            data_type=data_type,
            provider=provider_id,
            status=status,
            retry_count=retry_count or 0,
        )
        db.add(state)
    state.provider = provider_id
    state.status = status
    if retry_count is not None:
        state.retry_count = retry_count
    if watermark_date is not None:
        state.watermark_date = watermark_date
    if last_attempt_at is not None:
        state.last_attempt_at = last_attempt_at
    if last_success_at is not None:
        state.last_success_at = last_success_at
    state.error_message = error_message
    return state


def sync_asset_list(
    db: Session,
    provider: AKShareProvider = akshare_provider,
) -> dict[str, int]:
    """同步 A 股、ETF 与核心指数清单并更新退市停牌 is_active 标记。"""
    now = datetime.now(UTC)
    log_event(logger, logging.INFO, "sync.job.start", "开始同步全市场标的清单", scope="ASSET_LIST")
    _upsert_sync_state(
        db,
        "CN_ALL",
        "ASSET_LIST",
        provider_id=provider.provider_id,
        status="RUNNING",
        last_attempt_at=now,
    )
    db.commit()

    existing_map: dict[str, Asset] = {
        a.asset_id: a for a in db.scalars(select(Asset).where(Asset.market == "CN")).all()
    }

    upserted_count = 0
    deactivated_count = 0

    try:
        for asset_type in ("STOCK", "ETF", "INDEX"):
            typed = cast(AssetTypeLiteral, asset_type)
            items = provider.fetch_asset_list(typed)
            if not items:
                continue

            seen_ids: set[str] = set()
            for item in items:
                aid = item["asset_id"]
                seen_ids.add(aid)
                existing = existing_map.get(aid)
                if existing is None:
                    asset = Asset(
                        asset_id=aid,
                        market=item.get("market", "CN"),
                        exchange=item.get("exchange"),
                        symbol=item["symbol"],
                        name=item["name"],
                        pinyin=item.get("pinyin") or None,
                        asset_type=asset_type,
                        is_active=True,
                    )
                    db.add(asset)
                    existing_map[aid] = asset
                else:
                    existing.name = item["name"]
                    if item.get("pinyin"):
                        existing.pinyin = item["pinyin"]
                    if item.get("exchange"):
                        existing.exchange = item["exchange"]
                    existing.is_active = True
                upserted_count += 1

            for existing in existing_map.values():
                if (
                    existing.asset_type == asset_type
                    and existing.is_active
                    and existing.asset_id not in seen_ids
                ):
                    existing.is_active = False
                    deactivated_count += 1

        _upsert_sync_state(
            db,
            "CN_ALL",
            "ASSET_LIST",
            provider_id=provider.provider_id,
            status="SUCCESS",
            retry_count=0,
            watermark_date=date.today(),
            last_success_at=datetime.now(UTC),
            error_message=None,
        )
        db.commit()
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        prev = db.get(SyncState, ("CN_ALL", "ASSET_LIST"))
        next_retry = (prev.retry_count if prev else 0) + 1
        _upsert_sync_state(
            db,
            "CN_ALL",
            "ASSET_LIST",
            provider_id=provider.provider_id,
            status="FAILED",
            retry_count=next_retry,
            last_attempt_at=datetime.now(UTC),
            error_message=str(exc)[:500],
        )
        db.commit()
        log_event(
            logger,
            logging.ERROR,
            "sync.job.failed",
            f"同步全市场标的清单失败: {exc}",
            scope="ASSET_LIST",
        )
        raise

    log_event(
        logger,
        logging.INFO,
        "sync.job.finish",
        "完成全市场标的清单同步",
        scope="ASSET_LIST",
        upserted_count=upserted_count,
        deactivated_count=deactivated_count,
    )
    return {"upserted": upserted_count, "deactivated": deactivated_count}


def sync_asset_daily_quotes(
    db: Session,
    provider: AKShareProvider,
    asset_id: str,
    *,
    force: bool = False,
    full_refresh: bool = False,
) -> int:
    """增量或全量同步单只标的日线行情及复权因子，严禁覆写既有估值列。"""
    asset = db.get(Asset, asset_id)
    if asset is None or asset.asset_type not in {"STOCK", "ETF", "INDEX"}:
        return 0

    now = datetime.now(UTC)
    state = db.get(SyncState, (asset_id, "DAILY_QUOTE"))
    if _is_in_l2_cooldown(state, now, force=force or full_refresh):
        return 0

    _upsert_sync_state(
        db,
        asset_id,
        "DAILY_QUOTE",
        provider_id=provider.provider_id,
        status="RUNNING",
        last_attempt_at=now,
    )
    db.commit()

    is_incremental = bool(not full_refresh and state and state.watermark_date is not None)
    start_date = (
        (state.watermark_date - timedelta(days=3)).isoformat()
        if is_incremental and state and state.watermark_date is not None
        else DEFAULT_HISTORY_START
    )
    end_date = date.today().isoformat()

    latest_quote = db.scalar(
        select(DailyQuote)
        .where(DailyQuote.asset_id == asset_id)
        .order_by(DailyQuote.trade_date.desc())
        .limit(1)
    )
    inherited_factor = latest_quote.adj_factor if latest_quote else ONE

    try:
        records: list[DailyQuoteRecord] = provider.fetch_daily_quote_records(
            asset_id,
            start_date,
            end_date,
            asset_type=cast(AssetTypeLiteral, asset.asset_type),
            is_incremental_non_ex_dividend=is_incremental,
            inherited_adj_factor=inherited_factor,
        )
    except (UpstreamError, Exception) as exc:  # noqa: BLE001
        prev = db.get(SyncState, (asset_id, "DAILY_QUOTE"))
        next_retry = (prev.retry_count if prev else 0) + 1
        _upsert_sync_state(
            db,
            asset_id,
            "DAILY_QUOTE",
            provider_id=provider.provider_id,
            status="FAILED",
            retry_count=next_retry,
            last_attempt_at=datetime.now(UTC),
            error_message=str(exc)[:500],
        )
        db.commit()
        log_event(
            logger,
            logging.WARNING,
            "sync.asset.failed",
            f"标的日线同步失败: {asset_id} ({exc})",
            asset_id=asset_id,
            data_type="DAILY_QUOTE",
            retry_count=next_retry,
        )
        return 0

    if not records:
        _upsert_sync_state(
            db,
            asset_id,
            "DAILY_QUOTE",
            provider_id=provider.provider_id,
            status="SUCCESS",
            retry_count=0,
            last_success_at=datetime.now(UTC),
            error_message=None,
        )
        db.commit()
        return 0

    min_dt = records[0].trade_date
    max_dt = records[-1].trade_date
    prior_row = db.execute(
        select(DailyQuote.close, DailyQuote.adj_factor)
        .where(
            DailyQuote.asset_id == asset_id,
            DailyQuote.trade_date < min_dt,
        )
        .order_by(DailyQuote.trade_date.desc())
        .limit(1)
    ).first()
    prior_quote = (prior_row[0], prior_row[1]) if prior_row is not None else None
    records = derive_missing_daily_changes(records, prior_quote=prior_quote)

    existing_quotes: dict[date, DailyQuote] = {
        q.trade_date: q
        for q in db.scalars(
            select(DailyQuote).where(
                DailyQuote.asset_id == asset_id,
                DailyQuote.trade_date >= min_dt,
                DailyQuote.trade_date <= max_dt,
            )
        ).all()
    }

    repaired_rows = 0
    for r in records:
        existing = existing_quotes.get(r.trade_date)
        if existing is None:
            db.add(
                DailyQuote(
                    asset_id=asset_id,
                    trade_date=r.trade_date,
                    open=r.open,
                    high=r.high,
                    low=r.low,
                    close=r.close,
                    prev_close=r.pre_close,
                    change_pct=r.pct_change,
                    volume=r.volume,
                    amount=r.amount,
                    turnover_rate=r.turnover_rate,
                    adj_factor=r.adj_factor,
                )
            )
        else:
            if abs(existing.adj_factor - r.adj_factor) > ADJ_EPSILON:
                repaired_rows += 1
            existing.open = r.open
            existing.high = r.high
            existing.low = r.low
            existing.close = r.close
            existing.prev_close = r.pre_close
            existing.change_pct = r.pct_change
            existing.volume = r.volume
            existing.amount = r.amount
            existing.turnover_rate = r.turnover_rate
            existing.adj_factor = r.adj_factor

    if repaired_rows > 0:
        # 若窗口末日复权因子发生变化，联动校准紧随窗口后的下一交易日昨收与涨跌幅
        next_quote = db.scalar(
            select(DailyQuote)
            .where(DailyQuote.asset_id == asset_id, DailyQuote.trade_date > max_dt)
            .order_by(DailyQuote.trade_date.asc())
            .limit(1)
        )
        if next_quote is not None:
            last_rec = records[-1]
            eff_prev, eff_pct = compute_adj_aware_prev_close_and_pct(
                close=next_quote.close,
                adj_factor=next_quote.adj_factor,
                existing_prev_close=None,
                existing_change_pct=None,
                prior_close=last_rec.close,
                prior_adj_factor=last_rec.adj_factor,
            )
            next_quote.prev_close = eff_prev
            next_quote.change_pct = eff_pct
        log_event(
            logger,
            logging.INFO,
            "sync.adj_factor.repaired",
            f"除权重叠窗口检测到因子变化，已修复 {repaired_rows} 条 adj_factor",
            asset_id=asset_id,
            repaired_rows=repaired_rows,
        )

    _upsert_sync_state(
        db,
        asset_id,
        "DAILY_QUOTE",
        provider_id=provider.provider_id,
        status="SUCCESS",
        retry_count=0,
        watermark_date=max_dt,
        last_success_at=datetime.now(UTC),
        error_message=None,
    )
    db.commit()
    return len(records)


def sync_asset_valuation(
    db: Session,
    provider: AKShareProvider,
    asset_id: str,
    *,
    force: bool = False,
) -> int:
    """分列同步个股日度估值字段至既有 DailyQuote 行（绝不覆写 OHLCV）。"""
    asset = db.get(Asset, asset_id)
    if asset is None or asset.asset_type != "STOCK":
        return 0

    has_daily_quote = db.scalar(
        select(DailyQuote.trade_date).where(DailyQuote.asset_id == asset_id).limit(1)
    )
    if has_daily_quote is None:
        return 0

    now = datetime.now(UTC)
    state = db.get(SyncState, (asset_id, "VALUATION"))
    if _is_in_l2_cooldown(state, now, force=force):
        return 0

    _upsert_sync_state(
        db,
        asset_id,
        "VALUATION",
        provider_id=provider.provider_id,
        status="RUNNING",
        last_attempt_at=now,
    )
    db.commit()

    try:
        val_rows = provider.fetch_stock_valuation(asset_id)
    except (UpstreamError, Exception) as exc:  # noqa: BLE001
        prev = db.get(SyncState, (asset_id, "VALUATION"))
        next_retry = (prev.retry_count if prev else 0) + 1
        _upsert_sync_state(
            db,
            asset_id,
            "VALUATION",
            provider_id=provider.provider_id,
            status="FAILED",
            retry_count=next_retry,
            last_attempt_at=datetime.now(UTC),
            error_message=str(exc)[:500],
        )
        db.commit()
        log_event(
            logger,
            logging.WARNING,
            "sync.asset.failed",
            f"标的估值同步失败: {asset_id} ({exc})",
            asset_id=asset_id,
            data_type="VALUATION",
            retry_count=next_retry,
        )
        return 0

    if not val_rows:
        _upsert_sync_state(
            db,
            asset_id,
            "VALUATION",
            provider_id=provider.provider_id,
            status="SUCCESS",
            retry_count=0,
            last_success_at=datetime.now(UTC),
            error_message=None,
        )
        db.commit()
        return 0

    quote_map: dict[date, DailyQuote] = {
        q.trade_date: q
        for q in db.scalars(select(DailyQuote).where(DailyQuote.asset_id == asset_id)).all()
    }
    updated = 0
    max_dt: date | None = None
    for row in val_rows:
        dt: date = row["trade_date"]
        quote = quote_map.get(dt)
        if quote is None:
            continue
        quote.pe_ttm = row.get("pe_ttm")
        quote.pb = row.get("pb")
        quote.ps_ttm = row.get("ps_ttm")
        quote.total_market_cap = row.get("total_market_cap")
        quote.circulating_market_cap = row.get("circulating_market_cap")
        updated += 1
        if max_dt is None or dt > max_dt:
            max_dt = dt

    _upsert_sync_state(
        db,
        asset_id,
        "VALUATION",
        provider_id=provider.provider_id,
        status="SUCCESS",
        retry_count=0,
        watermark_date=max_dt,
        last_success_at=datetime.now(UTC),
        error_message=None,
    )
    db.commit()
    return updated


def collect_watched_pool_asset_ids(
    db: Session,
    *,
    user_id: str = DEFAULT_USER_ID,
) -> list[str]:
    """合并 watchlist_items、user_asset_meta、trade_records 与核心 5 指数 ID 集合。"""
    wl_ids = set(
        db.scalars(select(WatchlistItem.asset_id).where(WatchlistItem.user_id == user_id)).all()
    )
    meta_ids = set(
        db.scalars(select(UserAssetMeta.asset_id).where(UserAssetMeta.user_id == user_id)).all()
    )
    trade_ids = set(
        db.scalars(select(TradeRecord.asset_id).where(TradeRecord.user_id == user_id)).all()
    )
    core_existing = set(
        db.scalars(select(Asset.asset_id).where(Asset.asset_id.in_(CORE_OVERVIEW_INDEX_IDS))).all()
    )
    combined = sorted(wl_ids | meta_ids | trade_ids | core_existing)
    return combined


def sync_watched_pool(
    session_factory: sessionmaker[Session],
    provider: AKShareProvider = akshare_provider,
    *,
    asset_ids: Sequence[str] | None = None,
    force: bool = False,
    full_refresh: bool = False,
) -> dict[str, int]:
    """按市场最新交易日水位批量串行同步自选观测池与核心指数行情及估值。

    当 `full_refresh=True` 时，跳过水位过滤，对目标标的执行全历史原地重算（校准复权因子与
    送转股息率，不删旧行），完成后清空内存 K 线缓存。
    """
    with session_factory() as db:
        targets = (
            list(dict.fromkeys(asset_ids))
            if asset_ids is not None
            else collect_watched_pool_asset_ids(db)
        )

    latest_market_date = (
        None if full_refresh else probe_market_latest_trade_date(provider, force_refresh=True)
    )
    log_event(
        logger,
        logging.INFO,
        "sync.job.start",
        f"开始同步关注池 ({len(targets)} 只标的)",
        scope="WATCHED_POOL",
        target_count=len(targets),
        market_latest_trade_date=latest_market_date.isoformat() if latest_market_date else None,
        force=force,
        full_refresh=full_refresh,
    )

    from app.modules.financials.operations_sync import backfill_ttm_dividend_yield

    synced_assets = 0
    skipped_watermark = 0
    for aid in targets:
        with session_factory() as db:
            state = db.get(SyncState, (aid, "DAILY_QUOTE"))
            if (
                not force
                and not full_refresh
                and latest_market_date is not None
                and state is not None
                and state.watermark_date is not None
                and state.watermark_date >= latest_market_date
            ):
                skipped_watermark += 1
                continue

            sync_asset_daily_quotes(
                db,
                provider,
                aid,
                force=force or full_refresh,
                full_refresh=full_refresh,
            )
            sync_asset_valuation(db, provider, aid, force=force or full_refresh)
            if full_refresh:
                if backfill_ttm_dividend_yield(db, aid) > 0:
                    db.commit()
            synced_assets += 1

    if full_refresh and synced_assets > 0:
        from app.modules.market.service import clear_kline_cache

        clear_kline_cache()

    log_event(
        logger,
        logging.INFO,
        "sync.job.finish",
        "完成关注池批量同步",
        scope="WATCHED_POOL",
        synced_assets=synced_assets,
        skipped_watermark=skipped_watermark,
        full_refresh=full_refresh,
    )
    return {"synced_assets": synced_assets, "skipped_watermark": skipped_watermark}


def backfill_missing_daily_quote_changes(
    db: Session,
    *,
    asset_id: str | None = None,
) -> int:
    """扫描并回填存量日线中缺失的 prev_close 与 change_pct（兼容除权前后连续计算）。"""
    if asset_id is not None:
        target_ids = [asset_id]
    else:
        target_ids = list(
            db.scalars(
                select(DailyQuote.asset_id)
                .where(or_(DailyQuote.prev_close.is_(None), DailyQuote.change_pct.is_(None)))
                .distinct()
                .order_by(DailyQuote.asset_id.asc())
            ).all()
        )

    repaired_rows = 0
    for aid in target_ids:
        quotes = list(
            db.scalars(
                select(DailyQuote)
                .where(DailyQuote.asset_id == aid)
                .order_by(DailyQuote.trade_date.asc())
            ).all()
        )
        prev_quote: DailyQuote | None = None
        for row in quotes:
            if row.prev_close is None or row.change_pct is None:
                effective_prev, effective_pct = compute_adj_aware_prev_close_and_pct(
                    close=row.close,
                    adj_factor=row.adj_factor,
                    existing_prev_close=row.prev_close,
                    existing_change_pct=row.change_pct,
                    prior_close=prev_quote.close if prev_quote is not None else None,
                    prior_adj_factor=prev_quote.adj_factor if prev_quote is not None else None,
                )
                if effective_prev != row.prev_close or effective_pct != row.change_pct:
                    row.prev_close = effective_prev
                    row.change_pct = effective_pct
                    repaired_rows += 1
            prev_quote = row

    if repaired_rows > 0:
        db.commit()
    return repaired_rows


def schedule_asset_daily_sync(
    asset_id: str,
    *,
    session_factory: sessionmaker[Session] = SessionLocal,
    provider: AKShareProvider = akshare_provider,
) -> None:
    """后台异步单飞补齐单只标的日线与估值，避免阻塞列表/详情响应。"""

    def _run() -> None:
        with session_factory() as bg_db:
            synced = sync_asset_daily_quotes(bg_db, provider, asset_id, force=False)
            if synced > 0:
                sync_asset_valuation(bg_db, provider, asset_id, force=False)

    singleflight.submit_dedup((asset_id, "DAILY_QUOTE"), _run)


def warmup_intraday_cache(
    asset_id: str,
    *,
    asset_type: AssetTypeLiteral,
    pre_close: Decimal | None = None,
    provider: AKShareProvider = akshare_provider,
    wait_timeout_sec: float | None = None,
) -> list[dict[str, Any]] | None:
    """命中直接返回分时缓存；未命中则单飞预热（可选短等或纯后台异步），失败写短空防穿透。"""
    cache_key = f"{asset_id}:{asset_type}"
    cached = intraday_cache.get(cache_key)
    if cached is not None:
        return cached

    def _run() -> None:
        if intraday_cache.get(cache_key) is not None:
            return
        try:
            provider.fetch_intraday(
                asset_id,
                asset_type=asset_type,
                pre_close=pre_close,
                use_cache=True,
            )
        except Exception as exc:  # noqa: BLE001
            intraday_cache.set(cache_key, [], ttl_sec=60)
            log_event(
                logger,
                logging.WARNING,
                "sync.intraday.warmup_failed",
                f"分时缓存预热失败，写入空缓存降级: {asset_id} ({exc})",
                asset_id=asset_id,
                asset_type=asset_type,
            )

    if wait_timeout_sec is not None:
        singleflight.submit_and_wait((asset_id, "INTRADAY"), _run, timeout_sec=wait_timeout_sec)
        return intraday_cache.get(cache_key)

    singleflight.submit_dedup((asset_id, "INTRADAY"), _run)
    return None


def warmup_batch_spot_cache(
    asset_specs: Sequence[tuple[str, AssetTypeLiteral]],
    *,
    provider: AKShareProvider = akshare_provider,
    wait_timeout_sec: float = 2.5,
) -> dict[str, dict[str, Any]]:
    """一次性按单飞批量拉取多只标的的当日实时报价快照，并读取本地 SPOT 缓存结果。"""
    if not asset_specs:
        return {}

    missing: list[tuple[str, AssetTypeLiteral]] = []
    cached_out: dict[str, dict[str, Any]] = {}
    for asset_id, asset_type in asset_specs:
        cached = intraday_cache.get(f"SPOT:{asset_id}")
        if cached:
            cached_out[asset_id] = dict(cached[0])
        elif asset_type in {"STOCK", "ETF", "INDEX"}:
            missing.append((asset_id, asset_type))

    if not missing:
        return cached_out

    batch_key = (
        ",".join(sorted(aid for aid, _ in missing)),
        "BATCH_SPOT",
    )

    def _run() -> None:
        try:
            fetched = provider.fetch_realtime_quotes_batch(missing, use_cache=True)
            for aid, _ in missing:
                if aid not in fetched and intraday_cache.get(f"SPOT:{aid}") is None:
                    intraday_cache.set(f"SPOT:{aid}", [], ttl_sec=30)
        except Exception as exc:  # noqa: BLE001
            for aid, _ in missing:
                if intraday_cache.get(f"SPOT:{aid}") is None:
                    intraday_cache.set(f"SPOT:{aid}", [], ttl_sec=30)
            log_event(
                logger,
                logging.WARNING,
                "sync.spot_batch.failed",
                f"批量实时快照拉取失败，写入短空缓存降级: {exc}",
                count=len(missing),
            )

    singleflight.submit_and_wait(batch_key, _run, timeout_sec=wait_timeout_sec)

    for aid, _ in missing:
        cached = intraday_cache.get(f"SPOT:{aid}")
        if cached:
            cached_out[aid] = dict(cached[0])
    return cached_out
