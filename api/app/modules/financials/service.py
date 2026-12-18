"""财报分析领域查询服务（组装体检摘要、零请求联动时序与原始三表矩阵）。"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import AppError, NotFoundError
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset, SyncState
from app.modules.financials.analyzer import build_balance_structure, build_sankey_data
from app.modules.financials.canonical import (
    STATEMENT_LINES_BY_TYPE,
    parse_financial_amount,
)
from app.modules.financials.engine import (
    FORMULA_VERSION,
    ScopeSnapshot,
    build_scope_snapshots,
)
from app.modules.financials.models import FinancialMetric, FinancialStatement
from app.modules.financials.schemas import (
    BalanceStructureData,
    FinancialMetricPoint,
    FinancialMetricsResponse,
    FinancialStatementsResponse,
    FinancialSummaryResponse,
    FinancialSyncRequest,
    FinancialSyncResponse,
    HealthDimensions,
    ReportTemplateLiteral,
    RiskFlag,
    SankeyDiagramData,
    StatementLineRow,
    StatementPeriodMeta,
    StatementTypeLiteral,
    StatementViewLiteral,
)
from app.modules.financials.sync_service import (
    FINANCIAL_DATA_TYPE,
    evaluate_financial_sync_need,
    recompute_asset_financial_metrics,
    schedule_financial_sync_background,
)
from app.modules.sync.executor import get_l2_cooldown_remaining_sec

_ZERO = Decimal("0")
_ONE = Decimal("1")
_SIX_DP = Decimal("0.000001")


def _require_stock_asset(db: Session, asset_id: str) -> Asset:
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"标的不存在：{asset_id}",
            detail={"asset_id": asset_id},
        )
    if asset.asset_type != "STOCK":
        raise AppError(
            "FINANCIALS_NOT_APPLICABLE",
            f"标的类型 {asset.asset_type} 不适用企业财报分析",
            status_code=400,
            detail={"asset_id": asset_id, "asset_type": asset.asset_type},
        )
    return asset


def _resolve_template(asset: Asset, stmts: Sequence[FinancialStatement]) -> ReportTemplateLiteral:
    if stmts:
        last_tmpl = stmts[-1].report_template
        if last_tmpl in {"GENERAL", "BANK", "SECURITIES", "INSURANCE"}:
            return cast(ReportTemplateLiteral, last_tmpl)
    if asset.report_template in {"GENERAL", "BANK", "SECURITIES", "INSURANCE"}:
        return cast(ReportTemplateLiteral, asset.report_template)
    return "GENERAL"


def _maybe_trigger_lazy_sync(
    db: Session,
    asset_id: str,
    *,
    has_local: bool,
) -> FreshnessMeta:
    now = datetime.now(UTC)
    state = db.get(SyncState, (asset_id, FINANCIAL_DATA_TYPE))
    as_of = state.watermark_date if state is not None else None

    if not settings.enable_live_sync:
        return FreshnessMeta(
            source_mode="EOD",
            as_of=as_of,
            as_of_time=state.last_success_at if state is not None else None,
            is_stale=False,
            sync_status="READY",
            retry_after_sec=None,
        )

    decision = evaluate_financial_sync_need(
        asset_id,
        has_local_statements=has_local,
        state=state,
        now=now,
    )
    if decision == "RUNNING":
        return FreshnessMeta(
            source_mode="STALE_FALLBACK" if not has_local else "EOD",
            as_of=as_of,
            is_stale=False,
            sync_status="SYNCING",
            retry_after_sec=3,
        )
    if decision == "COOLDOWN":
        rem = get_l2_cooldown_remaining_sec(state, now)
        return FreshnessMeta(
            source_mode="STALE_FALLBACK",
            as_of=as_of,
            is_stale=True,
            sync_status="DEFERRED",
            retry_after_sec=max(5, rem),
        )
    if decision == "SHOULD_SYNC":
        schedule_financial_sync_background(asset_id, mode="incremental")
        return FreshnessMeta(
            source_mode="EOD" if has_local else "STALE_FALLBACK",
            as_of=as_of,
            is_stale=False,
            sync_status="SYNCING" if not has_local else "READY",
            retry_after_sec=3 if not has_local else None,
        )
    return FreshnessMeta(
        source_mode="EOD",
        as_of=as_of,
        as_of_time=state.last_success_at if state is not None else None,
        is_stale=False,
        sync_status="READY",
        retry_after_sec=None,
    )


def _metric_to_point(
    metric: FinancialMetric,
    stmt: FinancialStatement,
    snap: ScopeSnapshot | None,
) -> FinancialMetricPoint:
    extra = dict(metric.extra_metrics or {})
    dims_raw = extra.get("health_dimensions")
    health_dims = HealthDimensions.model_validate(dims_raw) if isinstance(dims_raw, dict) else None
    risk_flags = [RiskFlag.model_validate(item) for item in (metric.risk_flags or [])]

    balance_raw = build_balance_structure(
        report_template=metric.report_template,
        total_assets=stmt.total_assets,
        total_liabilities=stmt.total_liabilities,
        parent_equity=stmt.parent_equity,
        bs_items=stmt.balance_sheet_items or {},
    )
    balance_struct = (
        BalanceStructureData.model_validate(balance_raw) if balance_raw is not None else None
    )

    flow_source: dict[str, Any]
    if snap is not None and snap.flows:
        flow_source = {k: str(v) for k, v in snap.flows.items()}
    else:
        flow_source = dict(stmt.income_statement_items or {})

    sankey_raw = build_sankey_data(
        report_template=metric.report_template,
        revenue=metric.revenue,
        is_items=flow_source,
    )
    sankey = SankeyDiagramData.model_validate(sankey_raw) if sankey_raw is not None else None

    clean_extra = {k: v for k, v in extra.items() if k != "health_dimensions"}
    return FinancialMetricPoint(
        report_date=metric.report_date,
        announce_date=metric.announce_date,
        report_type=cast(Literal["Q1", "H1", "Q3", "FY"], stmt.report_type),
        period_scope=cast(Literal["FY", "SINGLE_Q", "TTM", "CUMULATIVE"], metric.period_scope),
        report_template=cast(ReportTemplateLiteral, metric.report_template),
        formula_version=metric.formula_version,
        revenue=metric.revenue,
        parent_net_profit=metric.parent_net_profit,
        deducted_net_profit=metric.deducted_net_profit,
        operating_cash_flow=metric.operating_cash_flow,
        free_cash_flow=metric.free_cash_flow,
        revenue_yoy=metric.revenue_yoy,
        parent_net_profit_yoy=metric.parent_net_profit_yoy,
        gross_margin=metric.gross_margin,
        net_margin=metric.net_margin,
        roe=metric.roe,
        roic=metric.roic,
        asset_turnover=metric.asset_turnover,
        equity_multiplier=metric.equity_multiplier,
        debt_to_asset=metric.debt_to_asset,
        ocf_to_net_profit=metric.ocf_to_net_profit,
        goodwill_to_equity=metric.goodwill_to_equity,
        current_ratio=metric.current_ratio,
        health_score=metric.health_score,
        health_grade=cast(
            Literal["STRONG", "NEUTRAL", "CAUTION", "RISK"] | None,
            metric.health_grade,
        ),
        health_dimensions=health_dims,
        risk_flags=risk_flags,
        extra_metrics=clean_extra,
        balance_structure=balance_struct,
        sankey=sankey,
    )


def _load_statements_and_metrics(
    db: Session,
    asset_id: str,
    period_scope: str,
) -> tuple[list[FinancialStatement], list[FinancialMetric]]:
    stmts = list(
        db.scalars(
            select(FinancialStatement)
            .where(FinancialStatement.asset_id == asset_id)
            .order_by(FinancialStatement.report_date.asc())
        ).all()
    )
    if not stmts:
        return [], []
    metrics = list(
        db.scalars(
            select(FinancialMetric)
            .where(
                FinancialMetric.asset_id == asset_id,
                FinancialMetric.period_scope == period_scope,
            )
            .order_by(FinancialMetric.report_date.asc())
        ).all()
    )
    if not metrics or any(m.formula_version < FORMULA_VERSION for m in metrics):
        recompute_asset_financial_metrics(db, asset_id)
        db.commit()
        metrics = list(
            db.scalars(
                select(FinancialMetric)
                .where(
                    FinancialMetric.asset_id == asset_id,
                    FinancialMetric.period_scope == period_scope,
                )
                .order_by(FinancialMetric.report_date.asc())
            ).all()
        )
    return stmts, metrics


def get_financial_summary(
    db: Session,
    asset_id: str,
    *,
    period_scope: Literal["TTM", "FY", "SINGLE_Q"] = "TTM",
) -> FinancialSummaryResponse:
    """获取顶部 30 秒体检评分、五维雷达、6 项排雷红绿灯、双环切片与桑基图。"""
    asset = _require_stock_asset(db, asset_id)
    stmts, metrics = _load_statements_and_metrics(db, asset_id, period_scope)
    freshness = _maybe_trigger_lazy_sync(db, asset_id, has_local=bool(stmts))
    tmpl = _resolve_template(asset, stmts)

    if not stmts or not metrics:
        return FinancialSummaryResponse(
            asset_id=asset_id,
            report_template=tmpl,
            period_scope=period_scope,
            formula_version=FORMULA_VERSION,
            freshness=freshness,
        )

    stmt_by_date = {s.report_date: s for s in stmts}
    snaps = build_scope_snapshots(stmts).get(period_scope, [])
    snap_by_date = {sp.statement.report_date: sp for sp in snaps}

    # 选取有核心收入或最新一期的指标作为首页摘要
    selected_metric = metrics[-1]
    for candidate in reversed(metrics):
        if candidate.revenue is not None or candidate.parent_net_profit is not None:
            selected_metric = candidate
            break

    stmt = stmt_by_date[selected_metric.report_date]
    point = _metric_to_point(selected_metric, stmt, snap_by_date.get(selected_metric.report_date))
    if freshness.as_of is None:
        freshness.as_of = selected_metric.report_date

    return FinancialSummaryResponse(
        asset_id=asset_id,
        report_template=tmpl,
        period_scope=period_scope,
        latest_report_date=selected_metric.report_date,
        announce_date=selected_metric.announce_date,
        formula_version=selected_metric.formula_version,
        health_score=point.health_score,
        health_grade=point.health_grade,
        health_dimensions=point.health_dimensions,
        risk_flags=point.risk_flags,
        headline_metrics=point,
        balance_structure=point.balance_structure,
        sankey=point.sankey,
        freshness=freshness,
    )


def get_financial_metrics(
    db: Session,
    asset_id: str,
    *,
    period_scope: Literal["FY", "SINGLE_Q", "TTM", "CUMULATIVE"] = "FY",
    limit: int = 20,
) -> FinancialMetricsResponse:
    """获取多期财务指标时序，包含五维雷达分、双环切片与桑基图以支撑零请求年份联动。"""
    asset = _require_stock_asset(db, asset_id)
    stmts, metrics = _load_statements_and_metrics(db, asset_id, period_scope)
    freshness = _maybe_trigger_lazy_sync(db, asset_id, has_local=bool(stmts))
    tmpl = _resolve_template(asset, stmts)

    if not stmts or not metrics:
        return FinancialMetricsResponse(
            asset_id=asset_id,
            report_template=tmpl,
            period_scope=period_scope,
            items=[],
            freshness=freshness,
        )

    stmt_by_date = {s.report_date: s for s in stmts}
    snap_by_date = {
        sp.statement.report_date: sp for sp in build_scope_snapshots(stmts).get(period_scope, [])
    }
    trimmed = metrics[-limit:] if limit > 0 else metrics
    points = [
        _metric_to_point(m, stmt_by_date[m.report_date], snap_by_date.get(m.report_date))
        for m in trimmed
        if m.report_date in stmt_by_date
    ]
    if freshness.as_of is None and points:
        freshness.as_of = points[-1].report_date

    return FinancialMetricsResponse(
        asset_id=asset_id,
        report_template=tmpl,
        period_scope=period_scope,
        items=points,
        freshness=freshness,
    )


def _extract_statement_item_map(
    stmt: FinancialStatement,
    statement_type: StatementTypeLiteral,
    *,
    snap: ScopeSnapshot | None,
    view: StatementViewLiteral,
) -> dict[str, Decimal | None]:
    if statement_type == "BALANCE_SHEET":
        raw = stmt.balance_sheet_items or {}
        out: dict[str, Decimal | None] = {k: parse_financial_amount(v) for k, v in raw.items()}
        out.setdefault("total_assets", stmt.total_assets)
        out.setdefault("total_liabilities", stmt.total_liabilities)
        if stmt.parent_equity is not None:
            out.setdefault("parent_equity", stmt.parent_equity)

        # 兼容历史已入库记录：实时补齐权益反推与派生有息/无息负债
        tot_eq = out.get("total_equity")
        min_eq = out.get("minority_equity")
        par_eq = out.get("parent_equity")
        if par_eq is None and tot_eq is not None:
            par_eq = max(_ZERO, tot_eq - min_eq) if min_eq is not None else tot_eq
            out["parent_equity"] = par_eq
        elif min_eq is None and tot_eq is not None and par_eq is not None:
            out["minority_equity"] = max(_ZERO, tot_eq - par_eq)

        st_debt = out.get("short_term_debt")
        if st_debt is None and (
            out.get("short_term_loans") is not None
            or out.get("non_current_liab_due_1y") is not None
        ):
            st_debt = (out.get("short_term_loans") or _ZERO) + (
                out.get("non_current_liab_due_1y") or _ZERO
            )
            out["short_term_debt"] = st_debt

        ib_debt = out.get("interest_bearing_debt")
        has_lt = any(
            out.get(k) is not None
            for k in ("long_term_loans", "bonds_payable", "lease_liabilities")
        )
        if ib_debt is None and (st_debt is not None or has_lt):
            ib_debt = (
                (st_debt or _ZERO)
                + (out.get("long_term_loans") or _ZERO)
                + (out.get("bonds_payable") or _ZERO)
                + (out.get("lease_liabilities") or _ZERO)
            )
            out["interest_bearing_debt"] = ib_debt

        if out.get("long_term_debt") is None and (has_lt or ib_debt is not None):
            out["long_term_debt"] = max(_ZERO, (ib_debt or _ZERO) - (st_debt or _ZERO))
        if out.get("non_interest_liabilities") is None and out.get("total_liabilities") is not None:
            out["non_interest_liabilities"] = max(
                _ZERO, (out["total_liabilities"] or _ZERO) - (ib_debt or _ZERO)
            )
        return out

    if view == "SINGLE_Q":
        if snap is None or not snap.flows:
            return {}
        return {k: v for k, v in snap.flows.items()}

    raw = (
        stmt.income_statement_items
        if statement_type == "INCOME_STATEMENT"
        else stmt.cash_flow_items
    ) or {}
    out = {k: parse_financial_amount(v) for k, v in raw.items()}
    if statement_type == "INCOME_STATEMENT":
        out.setdefault("total_operating_revenue", stmt.revenue)
        out.setdefault("parent_net_profit", stmt.parent_net_profit)
        out.setdefault("deducted_net_profit", stmt.deducted_net_profit)
    else:
        out.setdefault("operating_cash_flow", stmt.operating_cash_flow)
        out.setdefault("capex", stmt.capex)
    return out


def get_financial_statements(
    db: Session,
    asset_id: str,
    *,
    statement_type: StatementTypeLiteral = "INCOME_STATEMENT",
    view: StatementViewLiteral = "CUMULATIVE",
    limit: int = 12,
) -> FinancialStatementsResponse:
    """获取标准化有序的原始三表二维矩阵，支持累计/单季切换与同比增减幅。"""
    asset = _require_stock_asset(db, asset_id)
    stmts = list(
        db.scalars(
            select(FinancialStatement)
            .where(FinancialStatement.asset_id == asset_id)
            .order_by(FinancialStatement.report_date.asc())
        ).all()
    )
    freshness = _maybe_trigger_lazy_sync(db, asset_id, has_local=bool(stmts))
    effective_view: StatementViewLiteral = (
        "CUMULATIVE" if statement_type == "BALANCE_SHEET" else view
    )

    if not stmts:
        return FinancialStatementsResponse(
            asset_id=asset_id,
            statement_type=statement_type,
            view=effective_view,
            freshness=freshness,
        )

    tmpl = _resolve_template(asset, stmts)
    single_q_by_date: dict[date, ScopeSnapshot] = {}
    if effective_view == "SINGLE_Q":
        for sp in build_scope_snapshots(stmts).get("SINGLE_Q", []):
            single_q_by_date[sp.statement.report_date] = sp

    all_values_by_date: dict[date, dict[str, Decimal | None]] = {
        s.report_date: _extract_statement_item_map(
            s,
            statement_type,
            snap=single_q_by_date.get(s.report_date),
            view=effective_view,
        )
        for s in stmts
    }
    date_by_year_type: dict[tuple[int, str], date] = {
        (s.report_date.year, s.report_type): s.report_date for s in stmts
    }

    display_stmts = list(reversed(stmts[-limit:])) if limit > 0 else list(reversed(stmts))
    part_key = {"BALANCE_SHEET": "bs", "INCOME_STATEMENT": "is", "CASH_FLOW": "cf"}[statement_type]

    periods = [
        StatementPeriodMeta(
            report_date=s.report_date,
            announce_date=s.announce_date,
            report_type=cast(Literal["Q1", "H1", "Q3", "FY"], s.report_type),
            source_provider=(s.source_meta or {}).get(part_key),
        )
        for s in display_stmts
    ]

    line_defs = STATEMENT_LINES_BY_TYPE[statement_type]
    rows: list[StatementLineRow] = []
    for meta in line_defs:
        if tmpl not in meta.templates:
            continue
        vals: dict[str, str | None] = {}
        yoys: dict[str, str | None] = {}
        has_any = False
        for s in display_stmts:
            iso = s.report_date.isoformat()
            curr_val = all_values_by_date.get(s.report_date, {}).get(meta.key)
            vals[iso] = str(curr_val) if curr_val is not None else None
            if curr_val is not None:
                has_any = True

            prev_date = date_by_year_type.get((s.report_date.year - 1, s.report_type))
            prev_val = (
                all_values_by_date.get(prev_date, {}).get(meta.key)
                if prev_date is not None
                else None
            )
            if curr_val is not None and prev_val is not None and prev_val > _ZERO:
                yoy = ((curr_val / prev_val) - _ONE).quantize(_SIX_DP, rounding=ROUND_HALF_UP)
                yoys[iso] = str(yoy)
            else:
                yoys[iso] = None

        if has_any:
            rows.append(
                StatementLineRow(
                    key=meta.key,
                    label=meta.label,
                    group=meta.group,
                    is_highlight=meta.is_highlight,
                    depth=meta.depth,
                    values=vals,
                    yoy_values=yoys,
                )
            )

    last_meta = stmts[-1].source_meta or {}
    has_more_history = not bool(last_meta.get("full_history", False))
    if freshness.as_of is None:
        freshness.as_of = stmts[-1].report_date

    return FinancialStatementsResponse(
        asset_id=asset_id,
        statement_type=statement_type,
        view=effective_view,
        periods=periods,
        rows=rows,
        has_more_history=has_more_history,
        freshness=freshness,
    )


def trigger_financial_sync(
    db: Session,
    asset_id: str,
    body: FinancialSyncRequest,
) -> FinancialSyncResponse:
    """触发财报增量同步、拉取全历史或仅本地重算（202 Accepted）。"""
    _require_stock_asset(db, asset_id)

    if body.mode == "recompute_only":
        recompute_asset_financial_metrics(db, asset_id)
        db.commit()
        return FinancialSyncResponse(
            asset_id=asset_id,
            accepted=True,
            sync_status="READY",
            retry_after_sec=None,
        )

    now = datetime.now(UTC)
    state = db.get(SyncState, (asset_id, FINANCIAL_DATA_TYPE))
    rem = get_l2_cooldown_remaining_sec(state, now, force=(body.mode == "full_history"))
    if rem > 0:
        raise AppError(
            "FINANCIAL_SYNC_COOLDOWN",
            f"财报同步触发熔断保护冷却，请在 {rem} 秒后重试",
            status_code=429,
            detail={"asset_id": asset_id, "retry_after_sec": rem},
        )

    if settings.enable_live_sync:
        schedule_financial_sync_background(asset_id, mode=body.mode)
    return FinancialSyncResponse(
        asset_id=asset_id,
        accepted=True,
        sync_status="SYNCING",
        retry_after_sec=3,
    )
