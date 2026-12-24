"""同业横向对比查询服务（融合实时估值快照 + 按需补齐财报/日线/分红 + TTM 股息率兜底）。"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import AppError, NotFoundError
from app.core.schemas import FreshnessMeta
from app.modules.assets.models import Asset, SyncState
from app.modules.financials.models import Dividend, FinancialMetric
from app.modules.financials.operations_schemas import (
    FinancialPeersResponse,
    PeerMetricItem,
    PeerSyncStatusLiteral,
)
from app.modules.financials.operations_sync import (
    DIVIDEND_DATA_TYPE,
    evaluate_operations_sync_need,
    schedule_dividend_sync_background,
)
from app.modules.financials.sync_service import (
    FINANCIAL_DATA_TYPE,
    evaluate_financial_sync_need,
    schedule_financial_sync_background,
)
from app.modules.market.models import DailyQuote
from app.modules.sync.executor import (
    AssetTypeLiteral,
    schedule_asset_daily_sync,
    warmup_batch_spot_cache,
)
from app.plugins.providers.normalizers import to_decimal

_MAX_PEERS = 4
_ZERO = Decimal("0")
_SIX_DP = Decimal("0.000001")


def _latest_quote_map(db: Session, asset_ids: list[str]) -> dict[str, DailyQuote]:
    if not asset_ids:
        return {}
    result: dict[str, DailyQuote] = {}
    for aid in asset_ids:
        row = db.scalars(
            select(DailyQuote)
            .where(DailyQuote.asset_id == aid)
            .order_by(desc(DailyQuote.trade_date))
            .limit(1)
        ).first()
        if row is not None:
            result[aid] = row
    return result


def _latest_metric_map(
    db: Session,
    asset_ids: list[str],
    period_scope: Literal["TTM", "FY", "SINGLE_Q"],
) -> dict[str, FinancialMetric]:
    if not asset_ids:
        return {}
    result: dict[str, FinancialMetric] = {}
    for aid in asset_ids:
        row = db.scalars(
            select(FinancialMetric)
            .where(
                FinancialMetric.asset_id == aid,
                FinancialMetric.period_scope == period_scope,
            )
            .order_by(desc(FinancialMetric.report_date))
            .limit(1)
        ).first()
        if row is not None:
            result[aid] = row
    return result


def _dividend_snapshot_map(
    db: Session,
    asset_ids: list[str],
    as_of_date: date,
) -> tuple[set[str], dict[str, Decimal]]:
    """返回有历史分红记录的标的集合，以及各标的近 365 天除权派现总额。"""
    if not asset_ids:
        return set(), {}
    rows = db.execute(
        select(
            Dividend.asset_id,
            Dividend.ex_dividend_date,
            Dividend.cash_dividend_per_share,
        ).where(Dividend.asset_id.in_(asset_ids))
    ).all()
    has_any: set[str] = set()
    ttm_cash: dict[str, Decimal] = {}
    cutoff = as_of_date - timedelta(days=365)
    for aid, ex_date, cash in rows:
        has_any.add(aid)
        if (
            isinstance(ex_date, date)
            and cutoff < ex_date <= as_of_date
            and isinstance(cash, Decimal)
            and cash > _ZERO
        ):
            ttm_cash[aid] = ttm_cash.get(aid, _ZERO) + cash
    return has_any, ttm_cash


def _resolve_peer_sync_status(
    db: Session,
    asset_id: str,
    *,
    has_metric: bool,
    has_quote_valuation: bool,
    has_dividends: bool,
    allow_lazy_trigger: bool,
) -> PeerSyncStatusLiteral:
    if not settings.enable_live_sync:
        return "READY" if has_metric else "EMPTY"

    now = datetime.now(UTC)
    fin_state = db.get(SyncState, (asset_id, FINANCIAL_DATA_TYPE))
    fin_decision = evaluate_financial_sync_need(
        asset_id,
        has_local_statements=has_metric,
        state=fin_state,
        now=now,
    )
    div_state = db.get(SyncState, (asset_id, DIVIDEND_DATA_TYPE))
    div_decision = evaluate_operations_sync_need(
        asset_id,
        DIVIDEND_DATA_TYPE,
        has_local_data=has_dividends,
        state=div_state,
        now=now,
    )

    syncing = False
    if fin_decision == "RUNNING":
        syncing = True
    elif allow_lazy_trigger and not has_metric and fin_decision == "SHOULD_SYNC":
        schedule_financial_sync_background(asset_id, mode="incremental")
        syncing = True

    if div_decision == "RUNNING":
        syncing = True
    elif allow_lazy_trigger and not has_dividends and div_decision == "SHOULD_SYNC":
        schedule_dividend_sync_background(asset_id)
        syncing = True

    if allow_lazy_trigger and not has_quote_valuation:
        schedule_asset_daily_sync(asset_id)

    if syncing:
        return "SYNCING"
    return "READY" if has_metric else "EMPTY"


def _build_peer_item(
    asset: Asset,
    metric: FinancialMetric | None,
    quote: DailyQuote | None,
    spot: dict[str, Any] | None,
    ttm_cash_div: Decimal | None,
    has_any_div: bool,
    sync_status: PeerSyncStatusLiteral,
) -> PeerMetricItem:
    spot_pe = to_decimal(spot.get("pe_ttm")) if spot else None
    spot_pb = to_decimal(spot.get("pb")) if spot else None
    spot_mv = to_decimal(spot.get("total_market_cap")) if spot else None
    spot_close = to_decimal(spot.get("close")) if spot else None

    resolved_pe = spot_pe if spot_pe is not None else (quote.pe_ttm if quote is not None else None)
    resolved_pb = spot_pb if spot_pb is not None else (quote.pb if quote is not None else None)
    resolved_mv = (
        spot_mv if spot_mv is not None else (quote.total_market_cap if quote is not None else None)
    )
    resolved_close = (
        spot_close
        if (spot_close is not None and spot_close > _ZERO)
        else (quote.close if quote is not None and quote.close > _ZERO else None)
    )

    resolved_yield: Decimal | None = quote.dividend_yield if quote is not None else None
    if resolved_yield is None and has_any_div and resolved_close is not None:
        cash_sum = ttm_cash_div if ttm_cash_div is not None else _ZERO
        resolved_yield = (cash_sum / resolved_close).quantize(_SIX_DP, ROUND_HALF_UP)

    return PeerMetricItem(
        asset_id=asset.asset_id,
        name=asset.name,
        industry_name=asset.industry_name,
        report_date=metric.report_date if metric is not None else None,
        roe=metric.roe if metric is not None else None,
        gross_margin=metric.gross_margin if metric is not None else None,
        net_margin=metric.net_margin if metric is not None else None,
        revenue_yoy=metric.revenue_yoy if metric is not None else None,
        parent_net_profit_yoy=metric.parent_net_profit_yoy if metric is not None else None,
        ocf_to_net_profit=metric.ocf_to_net_profit if metric is not None else None,
        debt_to_asset=metric.debt_to_asset if metric is not None else None,
        pe_ttm=resolved_pe,
        pb=resolved_pb,
        dividend_yield=resolved_yield,
        total_market_cap=resolved_mv,
        health_score=metric.health_score if metric is not None else None,
        sync_status=sync_status,
    )


def get_financial_peers(
    db: Session,
    asset_id: str,
    *,
    peer_asset_ids: str | None = None,
    period_scope: Literal["TTM", "FY", "SINGLE_Q"] = "TTM",
) -> FinancialPeersResponse:
    """获取同业横向对比数据（融合批量实时估值 + 按需补齐财报/分红/日线）。"""
    target_asset = db.get(Asset, asset_id)
    if target_asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"标的不存在：{asset_id}",
            detail={"asset_id": asset_id},
        )
    if target_asset.asset_type != "STOCK":
        raise AppError(
            "FINANCIALS_NOT_APPLICABLE",
            f"标的类型 {target_asset.asset_type} 不适用同业财务对比",
            status_code=400,
            detail={"asset_id": asset_id, "asset_type": target_asset.asset_type},
        )

    is_custom = False
    peer_assets: list[Asset] = []

    if peer_asset_ids and peer_asset_ids.strip():
        is_custom = True
        requested: list[str] = []
        seen: set[str] = {asset_id}
        for raw in peer_asset_ids.split(","):
            pid = raw.strip().upper()
            if not pid or pid in seen:
                continue
            seen.add(pid)
            requested.append(pid)
            if len(requested) >= _MAX_PEERS:
                break
        if requested:
            rows = list(
                db.scalars(
                    select(Asset).where(
                        Asset.asset_id.in_(requested),
                        Asset.asset_type == "STOCK",
                    )
                ).all()
            )
            by_id = {r.asset_id: r for r in rows}
            peer_assets = [by_id[pid] for pid in requested if pid in by_id]
    elif target_asset.industry_name:
        candidates = list(
            db.scalars(
                select(Asset).where(
                    Asset.asset_type == "STOCK",
                    Asset.is_active.is_(True),
                    Asset.industry_name == target_asset.industry_name,
                    Asset.asset_id != asset_id,
                )
            ).all()
        )
        cand_ids = [c.asset_id for c in candidates]
        cand_metrics = _latest_metric_map(db, cand_ids, period_scope)
        cand_quotes = _latest_quote_map(db, cand_ids)
        candidates.sort(
            key=lambda c: (
                c.asset_id in cand_metrics,
                cand_quotes[c.asset_id].total_market_cap
                if c.asset_id in cand_quotes
                and cand_quotes[c.asset_id].total_market_cap is not None
                else Decimal("-1"),
            ),
            reverse=True,
        )
        peer_assets = candidates[:_MAX_PEERS]

    all_assets = [target_asset, *peer_assets]
    all_ids = [a.asset_id for a in all_assets]
    metrics_map = _latest_metric_map(db, all_ids, period_scope)
    quotes_map = _latest_quote_map(db, all_ids)
    has_div_set, ttm_cash_map = _dividend_snapshot_map(db, all_ids, datetime.now(UTC).date())

    # 批量融合腾讯实时快照，毫秒级补齐 PE(TTM) / PB / 总市值 / 现价（带盘中 25s 缓存）
    spot_map: dict[str, dict[str, Any]] = {}
    if settings.enable_live_sync:
        specs: list[tuple[str, AssetTypeLiteral]] = [(aid, "STOCK") for aid in all_ids]
        spot_map = warmup_batch_spot_cache(specs, wait_timeout_sec=2.0)

    target_quote = quotes_map.get(target_asset.asset_id)
    target_spot = spot_map.get(target_asset.asset_id)
    target_status = _resolve_peer_sync_status(
        db,
        target_asset.asset_id,
        has_metric=target_asset.asset_id in metrics_map,
        has_quote_valuation=bool(
            (target_quote is not None and target_quote.pe_ttm is not None)
            or (target_spot is not None and target_spot.get("pe_ttm") is not None)
        ),
        has_dividends=target_asset.asset_id in has_div_set,
        allow_lazy_trigger=True,
    )
    target_item = _build_peer_item(
        target_asset,
        metrics_map.get(target_asset.asset_id),
        target_quote,
        target_spot,
        ttm_cash_map.get(target_asset.asset_id),
        target_asset.asset_id in has_div_set,
        target_status,
    )

    peer_items: list[PeerMetricItem] = []
    any_syncing = target_status == "SYNCING"
    for p in peer_assets:
        p_quote = quotes_map.get(p.asset_id)
        p_spot = spot_map.get(p.asset_id)
        p_status = _resolve_peer_sync_status(
            db,
            p.asset_id,
            has_metric=p.asset_id in metrics_map,
            has_quote_valuation=bool(
                (p_quote is not None and p_quote.pe_ttm is not None)
                or (p_spot is not None and p_spot.get("pe_ttm") is not None)
            ),
            has_dividends=p.asset_id in has_div_set,
            allow_lazy_trigger=is_custom,
        )
        if p_status == "SYNCING":
            any_syncing = True
        peer_items.append(
            _build_peer_item(
                p,
                metrics_map.get(p.asset_id),
                p_quote,
                p_spot,
                ttm_cash_map.get(p.asset_id),
                p.asset_id in has_div_set,
                p_status,
            )
        )

    freshness = FreshnessMeta(
        source_mode="EOD",
        as_of=target_item.report_date,
        is_stale=False,
        sync_status="SYNCING" if any_syncing else "READY",
        retry_after_sec=3 if any_syncing else None,
    )

    return FinancialPeersResponse(
        asset_id=target_asset.asset_id,
        industry_name=target_asset.industry_name,
        period_scope=period_scope,
        is_custom_peers=is_custom,
        target=target_item,
        peers=peer_items,
        freshness=freshness,
    )
