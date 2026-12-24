"""主营构成与分红送配 REST 查询服务。"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal, cast

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import AppError, NotFoundError
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset, SyncState
from app.modules.financials.models import Dividend, RevenueBreakdown
from app.modules.financials.operations_schemas import (
    DividendAnnualSummary,
    DividendEventItem,
    DividendEventLiteral,
    DividendsResponse,
    OperationsSyncRequest,
    OperationsSyncResponse,
    RevenueBreakdownItem,
    RevenueBreakdownPeriodSeries,
    RevenueBreakdownResponse,
    RevenueCategoryLiteral,
)
from app.modules.financials.operations_sync import (
    DIVIDEND_DATA_TYPE,
    REVENUE_BREAKDOWN_DATA_TYPE,
    evaluate_operations_sync_need,
    schedule_dividend_sync_background,
    schedule_revenue_breakdown_sync_background,
)
from app.modules.market.models import DailyQuote
from app.modules.sync.executor import get_l2_cooldown_remaining_sec

_ZERO = Decimal("0")
_SIX_DP = Decimal("0.000001")
_MAX_HISTORY_PERIODS = 6
_MAX_STACK_ITEMS = 5


def _require_asset(
    db: Session,
    asset_id: str,
    *,
    allowed_types: set[str],
    context_label: str,
) -> Asset:
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"标的不存在：{asset_id}",
            detail={"asset_id": asset_id},
        )
    if asset.asset_type not in allowed_types:
        raise AppError(
            "FINANCIALS_NOT_APPLICABLE",
            f"标的类型 {asset.asset_type} 不适用{context_label}",
            status_code=400,
            detail={"asset_id": asset_id, "asset_type": asset.asset_type},
        )
    return asset


def _maybe_trigger_ops_sync(
    db: Session,
    asset_id: str,
    data_type: Literal["REVENUE_BREAKDOWN", "DIVIDEND"],
    *,
    has_local: bool,
) -> FreshnessMeta:
    now = datetime.now(UTC)
    state = db.get(SyncState, (asset_id, data_type))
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

    decision = evaluate_operations_sync_need(
        asset_id,
        data_type,
        has_local_data=has_local,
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
        return FreshnessMeta(
            source_mode="STALE_FALLBACK",
            as_of=as_of,
            is_stale=True,
            sync_status="DEFERRED",
            retry_after_sec=max(get_l2_cooldown_remaining_sec(state, now), 1),
        )
    if decision == "SHOULD_SYNC":
        if data_type == REVENUE_BREAKDOWN_DATA_TYPE:
            schedule_revenue_breakdown_sync_background(asset_id)
        else:
            schedule_dividend_sync_background(asset_id)
        return FreshnessMeta(
            source_mode="STALE_FALLBACK" if not has_local else "EOD",
            as_of=as_of,
            as_of_time=state.last_success_at if state is not None else None,
            is_stale=not has_local,
            sync_status="SYNCING",
            retry_after_sec=3,
        )
    return FreshnessMeta(
        source_mode="EOD",
        as_of=as_of,
        as_of_time=state.last_success_at if state is not None else None,
        is_stale=False,
        sync_status="READY",
        retry_after_sec=None,
    )


def _compress_period_items(rows: list[RevenueBreakdown]) -> list[RevenueBreakdownItem]:
    """将单期主营构成按收入降序保留前 N 大项目，其余汇总为「其他」。"""
    sorted_rows = sorted(
        rows,
        key=lambda r: (r.revenue is not None, r.revenue or _ZERO),
        reverse=True,
    )
    if len(sorted_rows) <= _MAX_STACK_ITEMS:
        return [
            RevenueBreakdownItem(
                item_name=r.item_name,
                revenue=r.revenue,
                revenue_ratio=r.revenue_ratio,
                cost=r.cost,
                gross_margin=r.gross_margin,
            )
            for r in sorted_rows
        ]
    head = sorted_rows[:_MAX_STACK_ITEMS]
    tail = sorted_rows[_MAX_STACK_ITEMS:]
    items = [
        RevenueBreakdownItem(
            item_name=r.item_name,
            revenue=r.revenue,
            revenue_ratio=r.revenue_ratio,
            cost=r.cost,
            gross_margin=r.gross_margin,
        )
        for r in head
    ]
    other_rev = sum((r.revenue for r in tail if r.revenue is not None), _ZERO)
    other_ratio = sum((r.revenue_ratio for r in tail if r.revenue_ratio is not None), _ZERO)
    other_cost = sum((r.cost for r in tail if r.cost is not None), _ZERO)
    has_rev = any(r.revenue is not None for r in tail)
    has_ratio = any(r.revenue_ratio is not None for r in tail)
    has_cost = any(r.cost is not None for r in tail)
    items.append(
        RevenueBreakdownItem(
            item_name="其他",
            revenue=other_rev if has_rev else None,
            revenue_ratio=other_ratio if has_ratio else None,
            cost=other_cost if has_cost else None,
            gross_margin=None,
        )
    )
    return items


def get_revenue_breakdown(
    db: Session,
    asset_id: str,
    *,
    category_type: RevenueCategoryLiteral = "PRODUCT",
    report_date: date | None = None,
) -> RevenueBreakdownResponse:
    """获取个股主营构成（按产品 / 行业 / 地区）及近 6 期演变序列。"""
    _require_asset(db, asset_id, allowed_types={"STOCK"}, context_label="主营构成分析")

    all_rows = list(
        db.scalars(
            select(RevenueBreakdown)
            .where(
                RevenueBreakdown.asset_id == asset_id,
                RevenueBreakdown.category_type == category_type,
            )
            .order_by(desc(RevenueBreakdown.report_date))
        ).all()
    )
    has_any_local = (
        bool(all_rows)
        or db.scalar(
            select(RevenueBreakdown.id).where(RevenueBreakdown.asset_id == asset_id).limit(1)
        )
        is not None
    )
    freshness = _maybe_trigger_ops_sync(
        db,
        asset_id,
        REVENUE_BREAKDOWN_DATA_TYPE,
        has_local=has_any_local,
    )

    if not all_rows:
        return RevenueBreakdownResponse(
            asset_id=asset_id,
            category_type=category_type,
            selected_report_date=None,
            available_dates=[],
            items=[],
            history_series=[],
            freshness=freshness,
        )

    grouped: dict[date, list[RevenueBreakdown]] = defaultdict(list)
    for row in all_rows:
        grouped[row.report_date].append(row)

    available_dates = sorted(grouped.keys(), reverse=True)
    selected_date: date = (
        report_date if (report_date is not None and report_date in grouped) else available_dates[0]
    )
    current_rows = sorted(
        grouped[selected_date],
        key=lambda r: (r.revenue is not None, r.revenue or _ZERO),
        reverse=True,
    )
    items = [
        RevenueBreakdownItem(
            item_name=r.item_name,
            revenue=r.revenue,
            revenue_ratio=r.revenue_ratio,
            cost=r.cost,
            gross_margin=r.gross_margin,
        )
        for r in current_rows
    ]

    history_dates = sorted(available_dates[:_MAX_HISTORY_PERIODS])
    history_series = [
        RevenueBreakdownPeriodSeries(
            report_date=d,
            items=_compress_period_items(grouped[d]),
        )
        for d in history_dates
    ]

    return RevenueBreakdownResponse(
        asset_id=asset_id,
        category_type=category_type,
        selected_report_date=selected_date,
        available_dates=available_dates,
        items=items,
        history_series=history_series,
        freshness=freshness,
    )


def get_dividends(
    db: Session,
    asset_id: str,
    *,
    limit: int = 30,
) -> DividendsResponse:
    """获取个股分红送配或 ETF 现金分红时间轴、年度汇总与最新 TTM 股息率。"""
    asset = _require_asset(db, asset_id, allowed_types={"STOCK", "ETF"}, context_label="分红分析")

    all_rows = list(
        db.scalars(
            select(Dividend)
            .where(Dividend.asset_id == asset_id)
            .order_by(
                Dividend.ex_dividend_date.desc().nullslast(),
                Dividend.report_date.desc().nullslast(),
                Dividend.announce_date.desc().nullslast(),
            )
        ).all()
    )
    freshness = _maybe_trigger_ops_sync(
        db,
        asset_id,
        DIVIDEND_DATA_TYPE,
        has_local=bool(all_rows),
    )

    cumulative_cash = sum(
        (
            r.cash_dividend_per_share
            for r in all_rows
            if r.cash_dividend_per_share is not None and r.cash_dividend_per_share > _ZERO
        ),
        _ZERO,
    ).quantize(_SIX_DP, ROUND_HALF_UP)

    annual_totals: dict[int, Decimal] = defaultdict(lambda: _ZERO)
    annual_counts: dict[int, int] = defaultdict(int)
    for r in all_rows:
        anchor = r.ex_dividend_date or r.pay_date or r.report_date or r.announce_date
        if (
            anchor is None
            or r.cash_dividend_per_share is None
            or r.cash_dividend_per_share <= _ZERO
        ):
            continue
        annual_totals[anchor.year] += r.cash_dividend_per_share
        annual_counts[anchor.year] += 1

    annual_summary = [
        DividendAnnualSummary(
            year=yr,
            total_cash_per_share=annual_totals[yr].quantize(_SIX_DP, ROUND_HALF_UP),
            event_count=annual_counts[yr],
        )
        for yr in sorted(annual_totals.keys())
    ]

    latest_quote = db.scalars(
        select(DailyQuote)
        .where(DailyQuote.asset_id == asset_id)
        .order_by(desc(DailyQuote.trade_date))
        .limit(1)
    ).first()
    latest_ttm_yield: Decimal | None = None
    if latest_quote is not None:
        if latest_quote.dividend_yield is not None:
            latest_ttm_yield = latest_quote.dividend_yield
        elif all_rows and latest_quote.close > _ZERO:
            cutoff = latest_quote.trade_date - timedelta(days=365)
            ttm_sum = sum(
                (
                    r.cash_dividend_per_share
                    for r in all_rows
                    if r.ex_dividend_date is not None
                    and cutoff < r.ex_dividend_date <= latest_quote.trade_date
                    and r.cash_dividend_per_share is not None
                    and r.cash_dividend_per_share > _ZERO
                ),
                _ZERO,
            )
            latest_ttm_yield = (ttm_sum / latest_quote.close).quantize(_SIX_DP, ROUND_HALF_UP)

    events = [
        DividendEventItem(
            report_date=r.report_date,
            announce_date=r.announce_date,
            record_date=r.record_date,
            ex_dividend_date=r.ex_dividend_date,
            pay_date=r.pay_date,
            event_type=cast(DividendEventLiteral, r.event_type),
            cash_dividend_per_share=r.cash_dividend_per_share,
            bonus_share_per_10=r.bonus_share_per_10,
            transfer_share_per_10=r.transfer_share_per_10,
            plan_desc=r.plan_desc,
            provider=r.provider,
        )
        for r in all_rows[:limit]
    ]

    return DividendsResponse(
        asset_id=asset_id,
        asset_type=asset.asset_type,
        cumulative_cash_per_share=cumulative_cash,
        latest_ttm_dividend_yield=latest_ttm_yield,
        annual_summary=annual_summary,
        events=events,
        freshness=freshness,
    )


def trigger_operations_sync(
    db: Session,
    asset_id: str,
    body: OperationsSyncRequest,
) -> OperationsSyncResponse:
    """手动触发主营构成与/或分红送配异步同步（202 Accepted）。"""
    asset = _require_asset(
        db, asset_id, allowed_types={"STOCK", "ETF"}, context_label="经营与分红同步"
    )
    triggered = False
    if body.scope in {"all", "revenue_breakdown"} and asset.asset_type == "STOCK":
        schedule_revenue_breakdown_sync_background(asset_id)
        triggered = True
    if body.scope in {"all", "dividends"}:
        schedule_dividend_sync_background(asset_id)
        triggered = True

    return OperationsSyncResponse(
        asset_id=asset_id,
        scope=body.scope,
        accepted=triggered,
        sync_status="SYNCING" if triggered else "READY",
        retry_after_sec=3 if triggered else None,
    )
