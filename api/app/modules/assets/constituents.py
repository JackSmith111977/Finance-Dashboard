"""ETF 与指数成分股权重落表、实时行情融合与拉动贡献聚合服务。"""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime, timedelta, timezone, tzinfo
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal, cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import NotFoundError
from app.modules.assets.models import Asset
from app.modules.assets.schemas import (
    AssetConstituentItemDTO,
    AssetConstituentsResponse,
    IndustryAllocationItemDTO,
)
from app.modules.market.models import AssetConstituent
from app.plugins.providers import AKShareProvider, akshare_provider
from app.plugins.providers.etf_constituents import (
    fetch_etf_industry_allocation,
    fetch_etf_pcf_constituents,
    fetch_etf_quarterly_constituents,
    fetch_index_constituents,
)
from app.plugins.providers.normalizers import ONE, PCT_QUANT, ZERO, to_decimal

logger = logging.getLogger("app.assets.constituents")

SourceTypeLiteral = Literal["ETF_PCF", "ETF_QUARTERLY", "INDEX_WEIGHT"]

_SOURCE_LABELS: dict[SourceTypeLiteral, str] = {
    "ETF_PCF": "今日 PCF 清单",
    "ETF_QUARTERLY": "季报重仓",
    "INDEX_WEIGHT": "指数官方权重",
}


def _get_cn_tz() -> tzinfo:
    try:
        return ZoneInfo("Asia/Shanghai")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=8))


_CN_TZ = _get_cn_tz()


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _is_snapshot_fresh(source_type: str, as_of_date: date, updated_at: datetime) -> bool:
    today_cn = datetime.now(_CN_TZ).date()
    updated_cn = _ensure_utc(updated_at).astimezone(_CN_TZ).date()
    if source_type == "ETF_PCF":
        return as_of_date >= today_cn or updated_cn >= today_cn
    return (today_cn - as_of_date).days <= 7 or (today_cn - updated_cn).days == 0


def _match_local_assets(
    db: Session,
    symbols: list[str],
) -> tuple[dict[tuple[str, str], Asset], dict[str, Asset]]:
    if not symbols:
        return {}, {}
    rows = list(
        db.scalars(
            select(Asset).where(
                Asset.symbol.in_(symbols),
                Asset.asset_type == "STOCK",
                Asset.is_active.is_(True),
            )
        ).all()
    )
    by_exch: dict[tuple[str, str], Asset] = {}
    by_sym: dict[str, Asset] = {}
    for row in rows:
        if row.exchange:
            by_exch[(row.symbol, row.exchange.upper())] = row
        by_sym.setdefault(row.symbol, row)
    return by_exch, by_sym


def _build_industry_allocation(
    rows: list[AssetConstituent],
) -> list[IndustryAllocationItemDTO]:
    totals: dict[str, Decimal] = {}
    has_named = False
    for row in rows:
        if row.weight is None or row.weight <= ZERO:
            continue
        ind = row.industry_name.strip() if row.industry_name else None
        if ind:
            has_named = True
            totals[ind] = totals.get(ind, ZERO) + row.weight
        else:
            totals["其他"] = totals.get("其他", ZERO) + row.weight

    if not has_named or not totals:
        return []

    ranked = sorted(totals.items(), key=lambda item: item[1], reverse=True)
    top_items = ranked[:8]
    rest_weight = sum((w for _, w in ranked[8:]), ZERO)
    result = [
        IndustryAllocationItemDTO(
            industry_name=name,
            weight=weight.quantize(PCT_QUANT, rounding=ROUND_HALF_UP),
        )
        for name, weight in top_items
    ]
    if rest_weight > ZERO:
        other_idx = next(
            (idx for idx, entry in enumerate(result) if entry.industry_name == "其他"),
            None,
        )
        if other_idx is not None:
            merged = (result[other_idx].weight + rest_weight).quantize(
                PCT_QUANT, rounding=ROUND_HALF_UP
            )
            result[other_idx] = IndustryAllocationItemDTO(industry_name="其他", weight=merged)
        else:
            result.append(
                IndustryAllocationItemDTO(
                    industry_name="其他",
                    weight=rest_weight.quantize(PCT_QUANT, rounding=ROUND_HALF_UP),
                )
            )
    return result


def _resolve_spot_target_id(
    constituent_asset_id: str | None,
    symbol: str,
    exchange: str | None,
) -> str | None:
    if constituent_asset_id and constituent_asset_id.endswith((".SSE", ".SZSE", ".BSE")):
        return constituent_asset_id
    if exchange in {"SSE", "SZSE", "BSE"} and symbol.isdigit():
        return f"{symbol}.{exchange}"
    return None


def _persist_constituent_snapshot(
    db: Session,
    *,
    asset_id: str,
    source_type: SourceTypeLiteral,
    as_of_date: date,
    source_label: str,
    entries: list[dict[str, Any]],
) -> list[AssetConstituent]:
    symbols = [str(item["symbol"]) for item in entries if item.get("symbol")]
    by_exch, by_sym = _match_local_assets(db, symbols)

    db.execute(
        delete(AssetConstituent).where(
            AssetConstituent.asset_id == asset_id,
            AssetConstituent.as_of_date == as_of_date,
            AssetConstituent.source_type == source_type,
        )
    )
    db.flush()

    orm_rows: list[AssetConstituent] = []
    for item in entries:
        sym = str(item["symbol"])
        exch = item.get("exchange")
        matched = (by_exch.get((sym, str(exch).upper())) if exch else None) or by_sym.get(sym)
        weight_val = to_decimal(item.get("weight"))
        shares_val = to_decimal(item.get("shares"))
        ind_val = item.get("industry_name") or (matched.industry_name if matched else None)
        extra_payload: dict[str, Any] = {"source_label": source_label}
        if exch:
            extra_payload["exchange"] = exch

        orm_obj = AssetConstituent(
            asset_id=asset_id,
            constituent_asset_id=matched.asset_id if matched is not None else None,
            constituent_symbol=sym,
            constituent_name=str(item["name"]),
            weight=(
                weight_val.quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                if weight_val is not None
                else None
            ),
            shares=shares_val,
            industry_name=ind_val,
            source_type=source_type,
            as_of_date=as_of_date,
            extra=extra_payload,
        )
        orm_rows.append(orm_obj)
        db.add(orm_obj)

    db.commit()
    orm_rows.sort(
        key=lambda r: (r.weight is None, -(r.weight or ZERO), r.constituent_symbol),
    )
    return orm_rows


def _sync_etf_snapshot(
    db: Session,
    asset: Asset,
    provider: AKShareProvider,
    *,
    refresh: bool,
) -> tuple[SourceTypeLiteral, date, str, list[AssetConstituent]] | None:
    try:
        pcf_data = fetch_etf_pcf_constituents(provider, asset.symbol)
    except Exception as exc:  # noqa: BLE001
        logger.warning("PCF 清单获取失败 %s，准备尝试季报重仓兜底: %s", asset.asset_id, exc)
        pcf_data = None

    if pcf_data is not None:
        raw_rows: list[dict[str, Any]] = pcf_data["rows"]
        symbols = [str(r["symbol"]) for r in raw_rows]
        by_exch, by_sym = _match_local_assets(db, symbols)

        spot_specs: list[tuple[str, Literal["STOCK", "ETF", "INDEX"]]] = []
        row_spot_keys: dict[str, str] = {}
        for r in raw_rows:
            sym = str(r["symbol"])
            exch = r.get("exchange")
            matched = (by_exch.get((sym, str(exch).upper())) if exch else None) or by_sym.get(sym)
            spot_id = _resolve_spot_target_id(
                matched.asset_id if matched else None,
                sym,
                str(exch).upper() if exch else (matched.exchange if matched else None),
            )
            if spot_id:
                row_spot_keys[sym] = spot_id
                spot_specs.append((spot_id, "STOCK"))

        spots = (
            provider.fetch_realtime_quotes_batch(spot_specs, use_cache=not refresh)
            if spot_specs
            else {}
        )

        row_values: list[tuple[dict[str, Any], Decimal]] = []
        total_mv = ZERO
        for r in raw_rows:
            sym = str(r["symbol"])
            spot_id = row_spot_keys.get(sym)
            spot = spots.get(spot_id) if spot_id else None
            close_px = to_decimal(spot.get("close")) if spot else None
            shares_val = to_decimal(r.get("shares"))
            sub_amt = to_decimal(r.get("substitute_amount"))

            if shares_val is not None and shares_val > ZERO and close_px and close_px > ZERO:
                mv = shares_val * close_px
            elif sub_amt is not None and sub_amt > ZERO:
                mv = sub_amt
            else:
                mv = ZERO
            total_mv += mv
            row_values.append((r, mv))

        unit_nav = to_decimal(pcf_data.get("creation_unit_nav"))
        denom = (
            unit_nav
            if unit_nav is not None and unit_nav > ZERO and unit_nav >= (total_mv * Decimal("0.5"))
            else total_mv
        )
        entries: list[dict[str, Any]] = []
        for r, mv in row_values:
            weight_val: Decimal | None = None
            if denom > ZERO and mv > ZERO:
                weight_val = min(ONE, (mv / denom)).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
            entries.append(
                {
                    "symbol": r["symbol"],
                    "name": r["name"],
                    "exchange": r.get("exchange"),
                    "shares": r.get("shares"),
                    "weight": weight_val,
                    "industry_name": None,
                }
            )
        entries.sort(
            key=lambda item: (item["weight"] is None, -(item["weight"] or ZERO), item["symbol"])
        )
        as_of_dt: date = pcf_data["as_of_date"]
        label = _SOURCE_LABELS["ETF_PCF"]
        saved = _persist_constituent_snapshot(
            db,
            asset_id=asset.asset_id,
            source_type="ETF_PCF",
            as_of_date=as_of_dt,
            source_label=label,
            entries=entries,
        )
        return "ETF_PCF", as_of_dt, label, saved

    quarterly = fetch_etf_quarterly_constituents(provider, asset.symbol)
    if quarterly is None:
        return None
    q_date: date = quarterly["as_of_date"]
    q_label = str(quarterly.get("report_label") or _SOURCE_LABELS["ETF_QUARTERLY"])
    saved = _persist_constituent_snapshot(
        db,
        asset_id=asset.asset_id,
        source_type="ETF_QUARTERLY",
        as_of_date=q_date,
        source_label=q_label,
        entries=list(quarterly["rows"]),
    )
    return "ETF_QUARTERLY", q_date, q_label, saved


def _sync_index_snapshot(
    db: Session,
    asset: Asset,
    provider: AKShareProvider,
) -> tuple[SourceTypeLiteral, date, str, list[AssetConstituent]] | None:
    idx_data = fetch_index_constituents(provider, asset.symbol, asset.exchange)
    if idx_data is None:
        return None
    idx_date: date = idx_data["as_of_date"]
    idx_label = str(idx_data.get("source_label") or _SOURCE_LABELS["INDEX_WEIGHT"])
    saved = _persist_constituent_snapshot(
        db,
        asset_id=asset.asset_id,
        source_type="INDEX_WEIGHT",
        as_of_date=idx_date,
        source_label=idx_label,
        entries=list(idx_data["rows"]),
    )
    return "INDEX_WEIGHT", idx_date, idx_label, saved


def get_asset_constituents(
    db: Session,
    *,
    asset_id: str,
    limit: int = 100,
    refresh: bool = False,
    provider: AKShareProvider = akshare_provider,
) -> AssetConstituentsResponse:
    """获取 ETF 或指数成分股权重清单、行业暴露分布与实时涨跌拉动贡献。"""
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise NotFoundError(
            "ASSET_NOT_FOUND",
            f"未找到指定标的：{asset_id}",
            detail={"asset_id": asset_id},
        )

    if asset.asset_type not in {"ETF", "INDEX"}:
        return AssetConstituentsResponse(
            asset_id=asset_id,
            asset_type=asset.asset_type,
            total_count=0,
        )

    latest_marker = db.scalar(
        select(AssetConstituent)
        .where(AssetConstituent.asset_id == asset_id)
        .order_by(AssetConstituent.as_of_date.desc(), AssetConstituent.updated_at.desc())
        .limit(1)
    )

    stored_rows: list[AssetConstituent] = []
    source_type: SourceTypeLiteral | None = None
    as_of_date: date | None = None
    source_label: str | None = None

    if (
        not refresh
        and latest_marker is not None
        and _is_snapshot_fresh(
            latest_marker.source_type,
            latest_marker.as_of_date,
            latest_marker.updated_at,
        )
    ):
        source_type = cast(SourceTypeLiteral, latest_marker.source_type)
        as_of_date = latest_marker.as_of_date
        stored_rows = list(
            db.scalars(
                select(AssetConstituent).where(
                    AssetConstituent.asset_id == asset_id,
                    AssetConstituent.as_of_date == as_of_date,
                    AssetConstituent.source_type == source_type,
                )
            ).all()
        )
        stored_rows.sort(
            key=lambda r: (r.weight is None, -(r.weight or ZERO), r.constituent_symbol)
        )
        if stored_rows:
            raw_lbl = stored_rows[0].extra.get("source_label")
            source_label = str(raw_lbl) if raw_lbl else _SOURCE_LABELS[source_type]

    can_live_fetch = settings.enable_live_sync or (provider is not akshare_provider)
    if not stored_rows and can_live_fetch:
        try:
            synced = (
                _sync_etf_snapshot(db, asset, provider, refresh=refresh)
                if asset.asset_type == "ETF"
                else _sync_index_snapshot(db, asset, provider)
            )
            if synced is not None:
                source_type, as_of_date, source_label, stored_rows = synced
        except Exception as exc:  # noqa: BLE001
            logger.warning("同步成分股快照失败 %s: %s", asset_id, exc)
            if latest_marker is not None:
                source_type = cast(SourceTypeLiteral, latest_marker.source_type)
                as_of_date = latest_marker.as_of_date
                stored_rows = list(
                    db.scalars(
                        select(AssetConstituent).where(
                            AssetConstituent.asset_id == asset_id,
                            AssetConstituent.as_of_date == as_of_date,
                            AssetConstituent.source_type == source_type,
                        )
                    ).all()
                )
                stored_rows.sort(
                    key=lambda r: (r.weight is None, -(r.weight or ZERO), r.constituent_symbol)
                )
                source_label = _SOURCE_LABELS[source_type]

    if not stored_rows:
        return AssetConstituentsResponse(
            asset_id=asset_id,
            asset_type=asset.asset_type,
            total_count=0,
        )

    weighted_values = [r.weight for r in stored_rows if r.weight is not None and r.weight > ZERO]
    top_10_weight = (
        sum(weighted_values[:10], ZERO).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
        if weighted_values
        else None
    )

    display_rows = stored_rows[:limit]
    spot_specs: list[tuple[str, Literal["STOCK", "ETF", "INDEX"]]] = []
    display_spot_ids: dict[str, str] = {}
    for row in display_rows:
        exch_raw = row.extra.get("exchange") if isinstance(row.extra, dict) else None
        sid = _resolve_spot_target_id(
            row.constituent_asset_id,
            row.constituent_symbol,
            str(exch_raw).upper() if exch_raw else None,
        )
        if sid:
            display_spot_ids[row.constituent_symbol] = sid
            spot_specs.append((sid, "STOCK"))

    spots: dict[str, dict[str, Any]] = {}
    if spot_specs and (can_live_fetch or provider._has_injected_ak or provider._spot_http_get):
        try:
            spots = provider.fetch_realtime_quotes_batch(spot_specs, use_cache=not refresh)
        except Exception as exc:  # noqa: BLE001
            logger.debug("拉取成分股实时快照失败 %s: %s", asset_id, exc)

    items_dto: list[AssetConstituentItemDTO] = []
    for row in display_rows:
        sid = display_spot_ids.get(row.constituent_symbol)
        spot = spots.get(sid) if sid else None
        latest_px = to_decimal(spot.get("close")) if spot else None
        chg_pct = to_decimal(spot.get("change_pct")) if spot else None
        contrib: Decimal | None = None
        if row.weight is not None and chg_pct is not None:
            contrib = (row.weight * chg_pct).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)

        items_dto.append(
            AssetConstituentItemDTO(
                constituent_asset_id=row.constituent_asset_id,
                symbol=row.constituent_symbol,
                name=row.constituent_name,
                weight=row.weight,
                shares=row.shares,
                industry_name=row.industry_name,
                latest_price=latest_px,
                change_pct=chg_pct,
                contribution_pct=contrib,
            )
        )

    industry_allocation: list[IndustryAllocationItemDTO] = []
    if asset.asset_type == "ETF" and can_live_fetch:
        try:
            raw_ind = fetch_etf_industry_allocation(provider, asset.symbol)
            if raw_ind:
                top_ind = raw_ind[:8]
                rest = sum((item["weight"] for item in raw_ind[8:]), ZERO)
                industry_allocation = [
                    IndustryAllocationItemDTO(
                        industry_name=str(item["industry_name"]),
                        weight=item["weight"],
                    )
                    for item in top_ind
                ]
                if rest > ZERO:
                    industry_allocation.append(
                        IndustryAllocationItemDTO(
                            industry_name="其他",
                            weight=rest.quantize(PCT_QUANT, rounding=ROUND_HALF_UP),
                        )
                    )
        except Exception as exc:  # noqa: BLE001
            logger.debug("获取 ETF 行业配置失败 %s: %s", asset_id, exc)

    if not industry_allocation:
        industry_allocation = _build_industry_allocation(stored_rows)

    return AssetConstituentsResponse(
        asset_id=asset_id,
        asset_type=asset.asset_type,
        source_type=source_type,
        source_label=source_label,
        as_of_date=as_of_date,
        total_count=len(stored_rows),
        top_10_weight=top_10_weight,
        items=items_dto,
        industry_allocation=industry_allocation,
    )
