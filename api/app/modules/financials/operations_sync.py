"""主营构成与分红送配同步调度、幂等入库及 TTM 股息率反哺服务。"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from sqlalchemy import Date, Numeric, column, select, update, values
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.logging import log_event
from app.core.resilience import UpstreamError
from app.modules.assets.models import Asset, SyncState
from app.modules.financials.models import Dividend, RevenueBreakdown
from app.modules.market.models import DailyQuote
from app.modules.sync.executor import (
    STALE_RUNNING_TIMEOUT_SEC,
    SingleflightCoordinator,
    get_l2_cooldown_remaining_sec,
    singleflight,
)
from app.plugins.providers.operations_provider import (
    DividendRecord,
    OperationsProvider,
    RevenueBreakdownRecord,
    operations_provider,
)

logger = logging.getLogger("app.financials.operations_sync")

REVENUE_BREAKDOWN_DATA_TYPE = "REVENUE_BREAKDOWN"
DIVIDEND_DATA_TYPE = "DIVIDEND"
DISCLOSURE_MONTHS: frozenset[int] = frozenset({1, 2, 3, 4, 7, 8, 10})
DISCLOSURE_WINDOW_RECHECK_SEC = 24 * 3600
OFF_SEASON_RECHECK_SEC = 7 * 24 * 3600
EMPTY_RESULT_RECHECK_SEC = 24 * 3600

SyncDecision = Literal["RUNNING", "SHOULD_SYNC", "UP_TO_DATE", "COOLDOWN"]
_ZERO = Decimal("0")
_ONE = Decimal("1")
_TEN = Decimal("10")
_SIX_DP = Decimal("0.000001")
_TTM_WINDOW_DAYS = 365


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


def evaluate_operations_sync_need(
    asset_id: str,
    data_type: Literal["REVENUE_BREAKDOWN", "DIVIDEND"],
    *,
    has_local_data: bool,
    state: SyncState | None,
    now: datetime,
    coordinator: SingleflightCoordinator = singleflight,
    running_timeout_sec: int = STALE_RUNNING_TIMEOUT_SEC,
) -> SyncDecision:
    """结合 Singleflight、僵尸 RUNNING 自愈与披露窗冷却判定是否发起同步。"""
    now_utc = _ensure_utc(now)
    in_flight = coordinator.is_in_flight((asset_id, data_type))
    db_running_fresh = False
    if state is not None and state.status == "RUNNING" and state.last_attempt_at is not None:
        db_running_fresh = (
            now_utc - _ensure_utc(state.last_attempt_at)
        ).total_seconds() < running_timeout_sec

    if in_flight or db_running_fresh:
        return "RUNNING"

    if get_l2_cooldown_remaining_sec(state, now_utc) > 0:
        return "COOLDOWN"

    # 先检查最近一次成功同步冷却窗：对于确实无分红的 ETF/次新股或无披露标的，
    # status=SUCCESS 且仍在 24h 冷却内时视为已同步（UP_TO_DATE），避免永久 SYNCING 死循环。
    if state is not None and state.status == "SUCCESS":
        checked_at = state.last_success_at or state.last_attempt_at
        if checked_at is not None:
            elapsed = (now_utc - _ensure_utc(checked_at)).total_seconds()
            if not has_local_data:
                cooldown = EMPTY_RESULT_RECHECK_SEC
            else:
                cooldown = (
                    DISCLOSURE_WINDOW_RECHECK_SEC
                    if now_utc.month in DISCLOSURE_MONTHS
                    else OFF_SEASON_RECHECK_SEC
                )
            if elapsed < cooldown:
                return "UP_TO_DATE"

    return "SHOULD_SYNC"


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
) -> None:
    state = db.get(SyncState, (target_key, data_type))
    now = datetime.now(UTC)
    if state is None:
        state = SyncState(
            target_key=target_key,
            data_type=data_type,
            provider=provider_id,
            status=status,
            retry_count=retry_count or 0,
            watermark_date=watermark_date,
            last_attempt_at=last_attempt_at or now,
            last_success_at=last_success_at,
            error_message=error_message,
        )
        db.add(state)
    else:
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
    db.flush()


def upsert_revenue_breakdowns(
    db: Session,
    asset_id: str,
    records: Sequence[RevenueBreakdownRecord],
) -> int:
    """按 (asset_id, report_date, category_type, item_name) 幂等写入主营构成。"""
    if not records:
        return 0
    dedup: dict[tuple[date, str, str], RevenueBreakdownRecord] = {}
    for rec in records:
        dedup[(rec.report_date, rec.category_type, rec.item_name)] = rec

    now = datetime.now(UTC)
    values = [
        {
            "asset_id": asset_id,
            "report_date": rec.report_date,
            "category_type": rec.category_type,
            "item_name": rec.item_name,
            "revenue": rec.revenue,
            "cost": rec.cost,
            "revenue_ratio": rec.revenue_ratio,
            "gross_margin": rec.gross_margin,
            "currency": rec.currency,
            "updated_at": now,
        }
        for rec in dedup.values()
    ]
    stmt = pg_insert(RevenueBreakdown).values(values)
    stmt = stmt.on_conflict_do_update(
        constraint="uq_revenue_breakdowns_key",
        set_={
            "revenue": stmt.excluded.revenue,
            "cost": stmt.excluded.cost,
            "revenue_ratio": stmt.excluded.revenue_ratio,
            "gross_margin": stmt.excluded.gross_margin,
            "currency": stmt.excluded.currency,
            "updated_at": stmt.excluded.updated_at,
        },
    )
    db.execute(stmt)
    db.flush()
    return len(values)


def upsert_dividends(
    db: Session,
    asset_id: str,
    records: Sequence[DividendRecord],
) -> int:
    """按 (asset_id, ex_dividend_date, report_date, event_type) 去重后幂等写入分红事件。"""
    if not records:
        return 0
    dedup: dict[tuple[date | None, date | None, str], DividendRecord] = {}
    for rec in records:
        key = (rec.ex_dividend_date, rec.report_date, rec.event_type)
        prev = dedup.get(key)
        # 同键冲突时优先保留字段更全（有派现金额/派息日/公告日）的记录
        if prev is None:
            dedup[key] = rec
            continue
        prev_score = sum(
            1
            for x in (
                prev.cash_dividend_per_share,
                prev.pay_date,
                prev.announce_date,
                prev.plan_desc,
            )
            if x is not None
        )
        curr_score = sum(
            1
            for x in (rec.cash_dividend_per_share, rec.pay_date, rec.announce_date, rec.plan_desc)
            if x is not None
        )
        if curr_score >= prev_score:
            dedup[key] = rec

    now = datetime.now(UTC)
    values = [
        {
            "asset_id": asset_id,
            "report_date": rec.report_date,
            "announce_date": rec.announce_date,
            "record_date": rec.record_date,
            "ex_dividend_date": rec.ex_dividend_date,
            "pay_date": rec.pay_date,
            "event_type": rec.event_type,
            "cash_dividend_per_share": rec.cash_dividend_per_share,
            "bonus_share_per_10": rec.bonus_share_per_10,
            "transfer_share_per_10": rec.transfer_share_per_10,
            "plan_desc": rec.plan_desc,
            "provider": rec.provider,
            "currency": rec.currency,
            "updated_at": now,
        }
        for rec in dedup.values()
    ]
    stmt = pg_insert(Dividend).values(values)
    stmt = stmt.on_conflict_do_update(
        constraint="uq_dividends_event",
        set_={
            "announce_date": stmt.excluded.announce_date,
            "record_date": stmt.excluded.record_date,
            "pay_date": stmt.excluded.pay_date,
            "cash_dividend_per_share": stmt.excluded.cash_dividend_per_share,
            "bonus_share_per_10": stmt.excluded.bonus_share_per_10,
            "transfer_share_per_10": stmt.excluded.transfer_share_per_10,
            "plan_desc": stmt.excluded.plan_desc,
            "provider": stmt.excluded.provider,
            "currency": stmt.excluded.currency,
            "updated_at": stmt.excluded.updated_at,
        },
    )
    db.execute(stmt)
    db.flush()
    return len(values)


def compute_ttm_dividend_yield_series(
    quotes: Sequence[tuple[date, Decimal]],
    cash_events: Sequence[tuple[date, Decimal]],
    split_events: Sequence[tuple[date, Decimal]] = (),
) -> dict[date, Decimal]:
    """纯函数：按 (T - 365天, T] 双指针滑窗计算每日 TTM 股息率（支持送转股本稀释折算）。

    1. 口径：单次送转股本放大倍数 k = 1 + (bonus_per_10 + transfer_per_10) / 10；
       累计股本系数 S_before(d) = Π_{s < d} k_s，S_after(T) = Π_{s <= T} k_s；
       Yield(T) = [Σ_{(T-365, T]} (D_i * S_before(d_i))] / (S_after(T) * Close_T)。
    2. 边界：纯现金分红股 S ≡ 1 退化为原始公式；收盘价 <= 0 跳过。
    3. 适用类型：STOCK / ETF。
    """
    if not quotes or not cash_events:
        return {}
    sorted_cash = sorted((d, amt) for d, amt in cash_events if amt > _ZERO)
    if not sorted_cash:
        return {}

    # 聚合每日送转股本放大倍数并按日期升序排列
    split_by_date: dict[date, Decimal] = {}
    for s_dt, mult in split_events:
        if mult > _ONE:
            split_by_date[s_dt] = split_by_date.get(s_dt, _ONE) * mult
    sorted_splits = sorted(split_by_date.items(), key=lambda x: x[0])

    # 预先将每笔现金派现乘以除权前累计股本系数 S_before(d_i)
    scaled_events: list[tuple[date, Decimal]] = []
    s_idx = 0
    s_before = _ONE
    n_splits = len(sorted_splits)
    for d_dt, amt in sorted_cash:
        while s_idx < n_splits and sorted_splits[s_idx][0] < d_dt:
            s_before *= sorted_splits[s_idx][1]
            s_idx += 1
        scaled_events.append((d_dt, amt * s_before))

    result: dict[date, Decimal] = {}
    left = 0
    right = 0
    window_sum = _ZERO
    n_events = len(scaled_events)

    split_ptr = 0
    s_after = _ONE

    for trade_date, close in sorted(quotes, key=lambda x: x[0]):
        while split_ptr < n_splits and sorted_splits[split_ptr][0] <= trade_date:
            s_after *= sorted_splits[split_ptr][1]
            split_ptr += 1

        cutoff = trade_date - timedelta(days=_TTM_WINDOW_DAYS)
        while right < n_events and scaled_events[right][0] <= trade_date:
            window_sum += scaled_events[right][1]
            right += 1
        while left < right and scaled_events[left][0] <= cutoff:
            window_sum -= scaled_events[left][1]
            left += 1

        denom = s_after * close
        if denom > _ZERO and window_sum > _ZERO:
            result[trade_date] = (window_sum / denom).quantize(_SIX_DP, ROUND_HALF_UP)
        elif close > _ZERO:
            result[trade_date] = _ZERO
    return result


def backfill_ttm_dividend_yield(db: Session, asset_id: str) -> int:
    """根据库内已落库除权分红与送转事件，按列批量回填 market.daily_quotes.dividend_yield。"""
    div_rows = db.execute(
        select(
            Dividend.ex_dividend_date,
            Dividend.cash_dividend_per_share,
            Dividend.bonus_share_per_10,
            Dividend.transfer_share_per_10,
        )
        .where(
            Dividend.asset_id == asset_id,
            Dividend.ex_dividend_date.is_not(None),
        )
        .order_by(Dividend.ex_dividend_date.asc())
    ).all()
    if not div_rows:
        return 0

    cash_events: list[tuple[date, Decimal]] = []
    split_events: list[tuple[date, Decimal]] = []
    for ex_dt, amt, bonus_10, transfer_10 in div_rows:
        if not isinstance(ex_dt, date):
            continue
        if isinstance(amt, Decimal) and amt > _ZERO:
            cash_events.append((ex_dt, amt))
        share_add = (bonus_10 if isinstance(bonus_10, Decimal) and bonus_10 > _ZERO else _ZERO) + (
            transfer_10 if isinstance(transfer_10, Decimal) and transfer_10 > _ZERO else _ZERO
        )
        if share_add > _ZERO:
            split_events.append((ex_dt, _ONE + share_add / _TEN))

    if not cash_events:
        return 0

    quote_rows = db.execute(
        select(DailyQuote.trade_date, DailyQuote.close, DailyQuote.dividend_yield)
        .where(DailyQuote.asset_id == asset_id)
        .order_by(DailyQuote.trade_date.asc())
    ).all()
    if not quote_rows:
        return 0

    computed = compute_ttm_dividend_yield_series(
        [(r[0], r[1]) for r in quote_rows],
        cash_events,
        split_events=split_events,
    )
    pending_rows: list[tuple[date, Decimal]] = []
    for trade_date, _close, old_yield in quote_rows:
        new_yield = computed.get(trade_date)
        if new_yield is None:
            continue
        if old_yield is not None and old_yield == new_yield:
            continue
        pending_rows.append((trade_date, new_yield))

    if not pending_rows:
        return 0

    dialect_name = db.bind.dialect.name if db.bind is not None else ""
    if dialect_name == "postgresql":
        # PostgreSQL 单条 UPDATE ... FROM (VALUES ...) 批量写库，避免数千次网络往返
        chunk_size = 1000
        for idx in range(0, len(pending_rows), chunk_size):
            chunk = pending_rows[idx : idx + chunk_size]
            val_table = (
                values(
                    column("td", Date),
                    column("dy", Numeric(12, 6)),
                    name="div_vals",
                )
                .data(chunk)
                .alias("div_vals")
            )
            db.execute(
                update(DailyQuote)
                .where(
                    DailyQuote.asset_id == asset_id,
                    DailyQuote.trade_date == val_table.c.td,
                )
                .values(dividend_yield=val_table.c.dy)
            )
    else:
        db.execute(
            update(DailyQuote),
            [
                {
                    "asset_id": asset_id,
                    "trade_date": td,
                    "dividend_yield": ny,
                }
                for td, ny in pending_rows
            ],
        )

    db.flush()
    return len(pending_rows)


def sync_asset_revenue_breakdown(
    db: Session,
    asset_id: str,
    *,
    provider: OperationsProvider = operations_provider,
) -> int:
    """同步单只个股的主营业务构成并更新 sync_states 水位。"""
    asset = db.get(Asset, asset_id)
    if asset is None or asset.asset_type != "STOCK":
        return 0

    _upsert_sync_state(
        db,
        asset_id,
        REVENUE_BREAKDOWN_DATA_TYPE,
        provider_id="em_f10",
        status="RUNNING",
        last_attempt_at=datetime.now(UTC),
    )
    db.commit()

    try:
        records = provider.fetch_revenue_breakdown(
            asset_id=asset.asset_id,
            symbol=asset.symbol,
            exchange=asset.exchange,
        )
        count = upsert_revenue_breakdowns(db, asset_id, records)
        latest_rdate = max((r.report_date for r in records), default=None)
        _upsert_sync_state(
            db,
            asset_id,
            REVENUE_BREAKDOWN_DATA_TYPE,
            provider_id="em_f10",
            status="SUCCESS",
            retry_count=0,
            watermark_date=latest_rdate,
            last_success_at=datetime.now(UTC),
            error_message=None,
        )
        db.commit()
        log_event(
            logger,
            logging.INFO,
            "sync.job.finish",
            f"主营构成同步完成 {asset_id}: {count} 条",
            scope=REVENUE_BREAKDOWN_DATA_TYPE,
            asset_id=asset_id,
            ok=count,
        )
        return count
    except Exception as exc:  # noqa: BLE001
        prev = db.get(SyncState, (asset_id, REVENUE_BREAKDOWN_DATA_TYPE))
        next_retry = (prev.retry_count if prev is not None else 0) + 1
        err_msg = exc.message if isinstance(exc, UpstreamError) else str(exc)
        _upsert_sync_state(
            db,
            asset_id,
            REVENUE_BREAKDOWN_DATA_TYPE,
            provider_id="em_f10",
            status="FAILED",
            retry_count=next_retry,
            last_attempt_at=datetime.now(UTC),
            error_message=err_msg[:500],
        )
        db.commit()
        log_event(
            logger,
            logging.WARNING,
            "sync.job.finish",
            f"主营构成同步失败 {asset_id}: {err_msg}",
            scope=REVENUE_BREAKDOWN_DATA_TYPE,
            asset_id=asset_id,
            failed=1,
        )
        return 0


def sync_asset_dividends(
    db: Session,
    asset_id: str,
    *,
    provider: OperationsProvider = operations_provider,
) -> dict[str, int]:
    """同步单只标的（个股/ETF）历史分红事件并自动反哺 daily_quotes.dividend_yield。"""
    asset = db.get(Asset, asset_id)
    if asset is None or asset.asset_type not in {"STOCK", "ETF"}:
        return {"events": 0, "backfilled_quotes": 0}

    provider_id = "cninfo" if asset.asset_type == "STOCK" else "sina"
    _upsert_sync_state(
        db,
        asset_id,
        DIVIDEND_DATA_TYPE,
        provider_id=provider_id,
        status="RUNNING",
        last_attempt_at=datetime.now(UTC),
    )
    db.commit()

    try:
        if asset.asset_type == "STOCK":
            records = provider.fetch_stock_dividends(asset_id=asset.asset_id, symbol=asset.symbol)
        else:
            records = provider.fetch_etf_dividends(
                asset_id=asset.asset_id,
                symbol=asset.symbol,
                exchange=asset.exchange,
            )
        count = upsert_dividends(db, asset_id, records)
        backfilled = backfill_ttm_dividend_yield(db, asset_id)
        latest_ex = max(
            (r.ex_dividend_date for r in records if r.ex_dividend_date is not None),
            default=None,
        )
        used_provider = records[0].provider if records else provider_id
        _upsert_sync_state(
            db,
            asset_id,
            DIVIDEND_DATA_TYPE,
            provider_id=used_provider,
            status="SUCCESS",
            retry_count=0,
            watermark_date=latest_ex,
            last_success_at=datetime.now(UTC),
            error_message=None,
        )
        db.commit()
        log_event(
            logger,
            logging.INFO,
            "sync.job.finish",
            f"分红同步完成 {asset_id}: {count} 条 / 回填 {backfilled} 日股息率",
            scope=DIVIDEND_DATA_TYPE,
            asset_id=asset_id,
            ok=count,
        )
        return {"events": count, "backfilled_quotes": backfilled}
    except Exception as exc:  # noqa: BLE001
        prev = db.get(SyncState, (asset_id, DIVIDEND_DATA_TYPE))
        next_retry = (prev.retry_count if prev is not None else 0) + 1
        err_msg = exc.message if isinstance(exc, UpstreamError) else str(exc)
        _upsert_sync_state(
            db,
            asset_id,
            DIVIDEND_DATA_TYPE,
            provider_id=provider_id,
            status="FAILED",
            retry_count=next_retry,
            last_attempt_at=datetime.now(UTC),
            error_message=err_msg[:500],
        )
        db.commit()
        log_event(
            logger,
            logging.WARNING,
            "sync.job.finish",
            f"分红同步失败 {asset_id}: {err_msg}",
            scope=DIVIDEND_DATA_TYPE,
            asset_id=asset_id,
            failed=1,
        )
        return {"events": 0, "backfilled_quotes": 0}


def schedule_revenue_breakdown_sync_background(
    asset_id: str,
    *,
    coordinator: SingleflightCoordinator = singleflight,
) -> None:
    """在 Singleflight 后台池异步调度主营构成同步。"""

    def _run() -> int:
        with SessionLocal() as session:
            return sync_asset_revenue_breakdown(session, asset_id)

    coordinator.submit_dedup((asset_id, REVENUE_BREAKDOWN_DATA_TYPE), _run)


def schedule_dividend_sync_background(
    asset_id: str,
    *,
    coordinator: SingleflightCoordinator = singleflight,
) -> None:
    """在 Singleflight 后台池异步调度分红送配同步与股息率反哺。"""

    def _run() -> dict[str, int]:
        with SessionLocal() as session:
            return sync_asset_dividends(session, asset_id)

    coordinator.submit_dedup((asset_id, DIVIDEND_DATA_TYPE), _run)
