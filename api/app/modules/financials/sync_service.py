"""财报多源调度、财报季冷却判定、保护性分表 UPSERT 与本地指标重算服务。"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.logging import log_event
from app.core.resilience import UpstreamError
from app.modules.assets.models import Asset, SyncState
from app.modules.financials.canonical import (
    CANONICAL_SCHEMA_VERSION,
    ReportTemplateType,
    extract_anchor_fields,
    parse_financial_amount,
)
from app.modules.financials.engine import compute_financial_metrics_for_asset
from app.modules.financials.models import FinancialMetric, FinancialStatement
from app.modules.sync.executor import (
    STALE_RUNNING_TIMEOUT_SEC,
    SingleflightCoordinator,
    get_l2_cooldown_remaining_sec,
    singleflight,
)
from app.plugins.providers.financial_provider import (
    FinancialProvider,
    FinancialStatementPayload,
    financial_provider,
)

logger = logging.getLogger("app.financials.sync")

FINANCIAL_DATA_TYPE = "FINANCIAL_STATEMENT"
DISCLOSURE_MONTHS: frozenset[int] = frozenset({1, 2, 3, 4, 7, 8, 10})
DISCLOSURE_WINDOW_RECHECK_SEC = 24 * 3600
OFF_SEASON_RECHECK_SEC = 7 * 24 * 3600
EMPTY_RESULT_RECHECK_SEC = 24 * 3600
FinancialSyncDecision = Literal["RUNNING", "SHOULD_SYNC", "UP_TO_DATE", "COOLDOWN"]
_ZERO = Decimal("0")
_BALANCE_TOLERANCE = Decimal("0.01")


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


def evaluate_financial_sync_need(
    asset_id: str,
    *,
    has_local_statements: bool,
    state: SyncState | None,
    now: datetime,
    coordinator: SingleflightCoordinator = singleflight,
    running_timeout_sec: int = STALE_RUNNING_TIMEOUT_SEC,
) -> FinancialSyncDecision:
    """结合 Singleflight、僵尸 RUNNING 自愈与财报季冷却窗判断是否需要后台同步。"""
    now_utc = _ensure_utc(now)
    in_flight = coordinator.is_in_flight((asset_id, FINANCIAL_DATA_TYPE))
    db_running_fresh = False
    if state is not None and state.status == "RUNNING" and state.last_attempt_at is not None:
        db_running_fresh = (
            now_utc - _ensure_utc(state.last_attempt_at)
        ).total_seconds() < running_timeout_sec

    if in_flight or db_running_fresh:
        return "RUNNING"

    if get_l2_cooldown_remaining_sec(state, now_utc) > 0:
        return "COOLDOWN"

    # 先判定最近一次成功同步冷却：防止尚无历史财报披露的新股陷入永久 SYNCING 死循环
    if state is not None and state.status == "SUCCESS":
        checked_at = state.last_success_at or state.last_attempt_at
        if checked_at is not None:
            elapsed = (now_utc - _ensure_utc(checked_at)).total_seconds()
            if not has_local_statements:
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
    *,
    provider_id: str,
    status: str,
    retry_count: int | None = None,
    watermark_date=None,
    last_attempt_at: datetime | None = None,
    last_success_at: datetime | None = None,
    error_message: str | None = None,
) -> SyncState:
    state = db.get(SyncState, (target_key, FINANCIAL_DATA_TYPE))
    if state is None:
        state = SyncState(
            target_key=target_key,
            data_type=FINANCIAL_DATA_TYPE,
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


def upsert_financial_statements_protective(
    db: Session,
    asset: Asset,
    payloads: Sequence[FinancialStatementPayload],
) -> int:
    """按子表独立保护性写入财报底表，支持缺失 announce_date 补齐与资产模板回写。"""
    if not payloads:
        return 0

    existing_rows = {
        stmt.report_date: stmt
        for stmt in db.scalars(
            select(FinancialStatement).where(FinancialStatement.asset_id == asset.asset_id)
        ).all()
    }
    now = datetime.now(UTC)
    detected_template: ReportTemplateType | None = None
    affected = 0

    for payload in payloads:
        stmt = existing_rows.get(payload.report_date)
        if stmt is None:
            stmt = FinancialStatement(
                asset_id=asset.asset_id,
                report_date=payload.report_date,
                report_type=payload.report_type,
                report_template=payload.report_template,
                currency=payload.currency,
                is_audited=payload.is_audited,
                balance_sheet_items={},
                income_statement_items={},
                cash_flow_items={},
                source_meta={},
            )
            db.add(stmt)
            existing_rows[payload.report_date] = stmt
        else:
            stmt.report_type = payload.report_type
            stmt.currency = payload.currency or stmt.currency
            if payload.is_audited is not None:
                stmt.is_audited = payload.is_audited

        # COALESCE 语义保护已有实际披露日
        if payload.announce_date is not None and (
            stmt.announce_date is None or payload.announce_date != stmt.announce_date
        ):
            stmt.announce_date = payload.announce_date

        if payload.report_template != "GENERAL" or stmt.report_template == "GENERAL":
            stmt.report_template = payload.report_template
            detected_template = payload.report_template
        elif detected_template is None:
            detected_template = payload.report_template

        # 仅覆写本次实际拉回的子表与对应锚点
        bs_items = (
            payload.bs_items
            if payload.bs_items is not None
            else dict(stmt.balance_sheet_items or {})
        )
        is_items = (
            payload.is_items
            if payload.is_items is not None
            else dict(stmt.income_statement_items or {})
        )
        cf_items = (
            payload.cf_items if payload.cf_items is not None else dict(stmt.cash_flow_items or {})
        )
        anchors = extract_anchor_fields(bs_items, is_items, cf_items)

        if payload.bs_items is not None:
            stmt.balance_sheet_items = bs_items
            stmt.total_assets = anchors["total_assets"]
            stmt.total_liabilities = anchors["total_liabilities"]
            stmt.parent_equity = anchors["parent_equity"]
        if payload.is_items is not None:
            stmt.income_statement_items = is_items
            stmt.revenue = anchors["revenue"]
            stmt.parent_net_profit = anchors["parent_net_profit"]
            stmt.deducted_net_profit = anchors["deducted_net_profit"]
        if payload.cf_items is not None:
            stmt.cash_flow_items = cf_items
            stmt.operating_cash_flow = anchors["operating_cash_flow"]
            stmt.capex = anchors["capex"]

        merged_meta = dict(stmt.source_meta or {})
        merged_meta.update(payload.source_meta)
        merged_meta["announce_complete"] = stmt.announce_date is not None
        merged_meta["schema_version"] = CANONICAL_SCHEMA_VERSION
        stmt.source_meta = merged_meta
        stmt.updated_at = now
        affected += 1

        # 资产负债恒等式校验
        tot_a = stmt.total_assets
        tot_l = stmt.total_liabilities
        tot_e = parse_financial_amount((stmt.balance_sheet_items or {}).get("total_equity")) or (
            stmt.parent_equity
        )
        if tot_a is not None and tot_l is not None and tot_e is not None and abs(tot_a) > _ZERO:
            diff_ratio = abs(tot_a - (tot_l + tot_e)) / abs(tot_a)
            if diff_ratio > _BALANCE_TOLERANCE:
                log_event(
                    logger,
                    logging.WARNING,
                    "financial.balance_mismatch",
                    f"{asset.asset_id} {payload.report_date} 资产负债勾稽偏差 {diff_ratio:.4f}",
                    asset_id=asset.asset_id,
                    report_date=str(payload.report_date),
                    diff_ratio=str(diff_ratio),
                )

    if asset.report_template == "NONE" and detected_template is not None:
        asset.report_template = detected_template

    db.flush()
    return affected


def recompute_asset_financial_metrics(db: Session, asset_id: str) -> int:
    """读取标的全部财报事实行并重算覆盖写入 market.financial_metrics。"""
    statements = list(
        db.scalars(
            select(FinancialStatement)
            .where(FinancialStatement.asset_id == asset_id)
            .order_by(FinancialStatement.report_date.asc())
        ).all()
    )
    computed = compute_financial_metrics_for_asset(statements)
    existing_map = {
        (m.period_scope, m.report_date): m
        for m in db.scalars(
            select(FinancialMetric).where(FinancialMetric.asset_id == asset_id)
        ).all()
    }
    now = datetime.now(UTC)
    keep_keys: set[tuple[str, object]] = set()
    for item in computed:
        key = (item.period_scope, item.report_date)
        keep_keys.add(key)
        target = existing_map.get(key)
        if target is None:
            item.updated_at = now
            db.add(item)
        else:
            target.announce_date = item.announce_date
            target.report_template = item.report_template
            target.formula_version = item.formula_version
            target.revenue = item.revenue
            target.parent_net_profit = item.parent_net_profit
            target.deducted_net_profit = item.deducted_net_profit
            target.operating_cash_flow = item.operating_cash_flow
            target.free_cash_flow = item.free_cash_flow
            target.revenue_yoy = item.revenue_yoy
            target.parent_net_profit_yoy = item.parent_net_profit_yoy
            target.gross_margin = item.gross_margin
            target.net_margin = item.net_margin
            target.roe = item.roe
            target.roic = item.roic
            target.asset_turnover = item.asset_turnover
            target.equity_multiplier = item.equity_multiplier
            target.debt_to_asset = item.debt_to_asset
            target.ocf_to_net_profit = item.ocf_to_net_profit
            target.goodwill_to_equity = item.goodwill_to_equity
            target.current_ratio = item.current_ratio
            target.health_score = item.health_score
            target.health_grade = item.health_grade
            target.risk_flags = item.risk_flags
            target.extra_metrics = item.extra_metrics
            target.updated_at = now

    for key, old_obj in existing_map.items():
        if key not in keep_keys:
            db.delete(old_obj)
    db.flush()
    return len(computed)


def sync_asset_financials(
    db: Session,
    asset_id: str,
    *,
    mode: Literal["incremental", "full_history", "recompute_only"] = "incremental",
    provider: FinancialProvider = financial_provider,
) -> dict[str, int]:
    """执行单只标的财报抓取、保护性入库与全口径本地重算，并更新 sync_states 水位。"""
    asset = db.get(Asset, asset_id)
    if asset is None or asset.asset_type != "STOCK":
        return {"statements": 0, "metrics": 0}

    now = datetime.now(UTC)
    if mode == "recompute_only":
        metric_count = recompute_asset_financial_metrics(db, asset_id)
        db.commit()
        return {"statements": 0, "metrics": metric_count}

    _upsert_sync_state(
        db,
        asset_id,
        provider_id="akshare",
        status="RUNNING",
        last_attempt_at=now,
    )
    db.commit()

    log_event(
        logger,
        logging.INFO,
        "sync.job.start",
        f"开始同步财报 {asset_id} (mode={mode})",
        scope=FINANCIAL_DATA_TYPE,
        asset_id=asset_id,
    )

    try:
        default_tmpl: ReportTemplateType = (
            asset.report_template
            if asset.report_template in {"GENERAL", "BANK", "SECURITIES", "INSURANCE"}
            else "GENERAL"
        )  # type: ignore[assignment]
        payloads = provider.fetch_financial_statements(
            asset_id=asset.asset_id,
            symbol=asset.symbol,
            exchange=asset.exchange,
            default_template=default_tmpl,
            mode=mode,
        )
        stmt_count = upsert_financial_statements_protective(db, asset, payloads)
        metric_count = recompute_asset_financial_metrics(db, asset_id)
        latest_rdate = max((p.report_date for p in payloads), default=None)
        _upsert_sync_state(
            db,
            asset_id,
            provider_id="akshare",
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
            f"财报同步完成 {asset_id}: {stmt_count} 期 / {metric_count} 指标行",
            scope=FINANCIAL_DATA_TYPE,
            asset_id=asset_id,
            ok=stmt_count,
        )
        return {"statements": stmt_count, "metrics": metric_count}
    except Exception as exc:  # noqa: BLE001
        prev_state = db.get(SyncState, (asset_id, FINANCIAL_DATA_TYPE))
        next_retry = (prev_state.retry_count if prev_state is not None else 0) + 1
        err_msg = exc.message if isinstance(exc, UpstreamError) else str(exc)
        _upsert_sync_state(
            db,
            asset_id,
            provider_id="akshare",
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
            f"财报同步失败进入退避 {asset_id}: {err_msg}",
            scope=FINANCIAL_DATA_TYPE,
            asset_id=asset_id,
            failed=1,
        )
        return {"statements": 0, "metrics": 0}


def schedule_financial_sync_background(
    asset_id: str,
    *,
    mode: Literal["incremental", "full_history", "recompute_only"] = "incremental",
    coordinator: SingleflightCoordinator = singleflight,
) -> None:
    """在 Singleflight 后台重同步池中异步调度财报同步任务。"""

    def _run() -> dict[str, int]:
        with SessionLocal() as session:
            return sync_asset_financials(session, asset_id, mode=mode)

    coordinator.submit_dedup((asset_id, FINANCIAL_DATA_TYPE), _run)
