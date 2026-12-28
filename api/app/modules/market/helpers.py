"""行情域共享 ORM/DTO 转换、指标上下文构建与提醒契约映射辅助函数。"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta, timezone, tzinfo
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr
from app.modules.assets.models import Asset
from app.modules.market.kline_engine import DailyQuoteRecord
from app.modules.market.models import DailyQuote
from app.modules.watchlist.models import UserAssetMeta
from app.plugins.metrics import AlertEvaluator, AlertRuleConfig, MetricContext, metric_registry
from app.plugins.providers.normalizers import (
    ADJ_QUANT,
    ONE,
    PCT_QUANT,
    PRICE_QUANT,
    ZERO,
    compute_adj_aware_prev_close_and_pct,
    parse_trade_date,
    to_decimal,
)

DEFAULT_USER_ID = "default"
AlertSourceApi = Literal["TARGET_BUY", "TARGET_SELL", "RULE"]


class AssetSummaryDTO(BaseModel):
    """全站通用标的基础摘要模型。"""

    asset_id: str
    market: str
    exchange: str | None = None
    symbol: str
    name: str
    asset_type: str
    industry_name: str | None = None
    currency: str = "CNY"
    is_active: bool = True


class DailyQuoteDTO(BaseModel):
    """最新日线行情与估值快照模型。"""

    trade_date: str
    open: DecimalStr | None = None
    high: DecimalStr | None = None
    low: DecimalStr | None = None
    close: DecimalStr
    prev_close: DecimalStr | None = None
    change_pct: DecimalStr | None = None
    volume: DecimalStr | None = None
    amount: DecimalStr | None = None
    turnover_rate: DecimalStr | None = None
    pe_ttm: DecimalStr | None = None
    pb: DecimalStr | None = None
    ps_ttm: DecimalStr | None = None
    dividend_yield: DecimalStr | None = None
    total_market_cap: DecimalStr | None = None


class TagItemDTO(BaseModel):
    """自定义颜色标签结构。"""

    label: str = Field(..., min_length=1, max_length=32)
    color: str = Field(default="#3b82f6", min_length=1, max_length=32)


class AlertRuleItemDTO(BaseModel):
    """单条指标预警规则结构。"""

    rule_id: int | None = None
    metric: str = Field(..., min_length=1, max_length=64)
    op: Literal["lt", "lte", "gt", "gte", "<", "<=", ">", ">="]
    threshold: DecimalStr
    enabled: bool = True
    label: str | None = None


class PriceLevelDTO(BaseModel):
    """用户自定义水平支撑/压力参考线结构。"""

    id: str = Field(..., min_length=1, max_length=64)
    price: DecimalStr
    label: str = Field(default="", max_length=32)
    kind: Literal["SUPPORT", "RESISTANCE", "CUSTOM"] = "CUSTOM"
    color: str = Field(default="#3b82f6", min_length=1, max_length=32)


class UserAssetMetaDTO(BaseModel):
    """用户观测元数据只读视图模型。"""

    tags: list[TagItemDTO] = Field(default_factory=list)
    note: str | None = None
    target_buy_price: DecimalStr | None = None
    target_sell_price: DecimalStr | None = None
    alert_rules: list[dict[str, Any]] = Field(default_factory=list)
    price_levels: list[PriceLevelDTO] = Field(default_factory=list)


class MetricValueDTO(BaseModel):
    """单项指标计算结果视图模型。"""

    value: DecimalStr | None = None
    zone: str | None = None


class TriggeredAlertItemDTO(BaseModel):
    """触发态预警统一响应模型（兼容已知规则与已下线指标平滑降级）。"""

    source: AlertSourceApi
    rule_id: int | None = None
    metric: str
    label: str
    threshold: DecimalStr
    actual: DecimalStr | None = None
    status: Literal["TRIGGERED", "UNKNOWN_METRIC"] = "TRIGGERED"


def asset_orm_to_summary(asset: Asset) -> AssetSummaryDTO:
    """将 Asset ORM 实体转换为标准化 AssetSummaryDTO。"""
    return AssetSummaryDTO(
        asset_id=asset.asset_id,
        market=asset.market,
        exchange=asset.exchange,
        symbol=asset.symbol,
        name=asset.name,
        asset_type=asset.asset_type,
        industry_name=asset.industry_name,
        currency=asset.currency,
        is_active=asset.is_active,
    )


def daily_quote_orm_to_record(quote: DailyQuote) -> DailyQuoteRecord:
    """将 DailyQuote ORM 行映射为 kline_engine 与 MetricContext 所需定点数记录。"""
    return DailyQuoteRecord(
        trade_date=quote.trade_date,
        open=quote.open,
        high=quote.high,
        low=quote.low,
        close=quote.close,
        pre_close=quote.prev_close,
        volume=quote.volume,
        amount=quote.amount,
        turnover_rate=quote.turnover_rate,
        pct_change=quote.change_pct,
        adj_factor=quote.adj_factor,
        pe_ttm=quote.pe_ttm,
        pb=quote.pb,
        ps_ttm=quote.ps_ttm,
        dividend_yield=quote.dividend_yield,
        total_mv=quote.total_market_cap,
    )


def daily_quote_orm_to_dto(
    quote: DailyQuote,
    *,
    prev_quote: DailyQuote | None = None,
) -> DailyQuoteDTO:
    """将 DailyQuote ORM 行转换为 REST API 响应对象（支持基于前收动态推导缺失涨跌幅）。"""
    effective_prev, effective_pct = compute_adj_aware_prev_close_and_pct(
        close=quote.close,
        adj_factor=quote.adj_factor,
        existing_prev_close=quote.prev_close,
        existing_change_pct=quote.change_pct,
        prior_close=prev_quote.close if prev_quote is not None else None,
        prior_adj_factor=prev_quote.adj_factor if prev_quote is not None else None,
    )
    return DailyQuoteDTO(
        trade_date=quote.trade_date.isoformat(),
        open=quote.open,
        high=quote.high,
        low=quote.low,
        close=quote.close,
        prev_close=effective_prev,
        change_pct=effective_pct,
        volume=quote.volume,
        amount=quote.amount,
        turnover_rate=quote.turnover_rate,
        pe_ttm=quote.pe_ttm,
        pb=quote.pb,
        ps_ttm=quote.ps_ttm,
        dividend_yield=quote.dividend_yield,
        total_market_cap=quote.total_market_cap,
    )


def daily_quote_record_to_dto(record: DailyQuoteRecord) -> DailyQuoteDTO:
    """将 DailyQuoteRecord（含盘中合成虚拟当日行）转换为 REST API 响应对象。"""
    return DailyQuoteDTO(
        trade_date=record.trade_date.isoformat(),
        open=record.open,
        high=record.high,
        low=record.low,
        close=record.close,
        prev_close=record.pre_close,
        change_pct=record.pct_change,
        volume=record.volume,
        amount=record.amount,
        turnover_rate=record.turnover_rate,
        pe_ttm=record.pe_ttm,
        pb=record.pb,
        ps_ttm=record.ps_ttm,
        dividend_yield=record.dividend_yield,
        total_market_cap=record.total_mv,
    )


def _get_cn_market_tz() -> tzinfo:
    try:
        return ZoneInfo("Asia/Shanghai")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=8))


_CN_MARKET_TZ = _get_cn_market_tz()


def _parse_intraday_bar_utc(raw_ts: Any) -> datetime | None:
    if raw_ts is None:
        return None
    if isinstance(raw_ts, datetime):
        dt = raw_ts
    else:
        text = str(raw_ts).strip()
        if not text:
            return None
        try:
            dt = datetime.fromisoformat(text)
        except ValueError:
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=_CN_MARKET_TZ)
    return dt.astimezone(UTC)


def extract_latest_day_intraday_bars(
    cached_bars: Sequence[Mapping[str, Any]] | None,
) -> list[dict[str, Any]]:
    """从分时缓冲序列（可能含多日）中截取最新交易日的当日分钟级点位。"""
    if not cached_bars:
        return []

    parsed_pairs = [
        (dt, dict(bar))
        for bar in cached_bars
        if (dt := parse_trade_date(bar.get("timestamp"))) is not None
    ]
    if not parsed_pairs:
        return [dict(bar) for bar in cached_bars]

    latest_day = max(dt for dt, _ in parsed_pairs)
    return [bar for dt, bar in parsed_pairs if dt == latest_day]


def _scale_valuation_fields(
    latest_db_quote: DailyQuote | None,
    *,
    close_val: Decimal,
    pre_close_val: Decimal | None,
) -> tuple[Decimal | None, Decimal | None, Decimal | None, Decimal | None, Decimal | None]:
    """按最新现价相对昨收涨跌幅动态缩放已有 EOD 估值与市值，保持指标口径连续。"""
    pe_ttm: Decimal | None = None
    pb: Decimal | None = None
    ps_ttm: Decimal | None = None
    dividend_yield: Decimal | None = None
    total_mv: Decimal | None = None

    if latest_db_quote is not None and pre_close_val is not None and pre_close_val > ZERO:
        ratio = close_val / pre_close_val
        if latest_db_quote.pe_ttm is not None:
            pe_ttm = (latest_db_quote.pe_ttm * ratio).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        if latest_db_quote.pb is not None:
            pb = (latest_db_quote.pb * ratio).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        if latest_db_quote.ps_ttm is not None:
            ps_ttm = (latest_db_quote.ps_ttm * ratio).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        if latest_db_quote.total_market_cap is not None:
            total_mv = (latest_db_quote.total_market_cap * ratio).quantize(
                PRICE_QUANT, rounding=ROUND_HALF_UP
            )
        if latest_db_quote.dividend_yield is not None and ratio > ZERO:
            dividend_yield = (latest_db_quote.dividend_yield / ratio).quantize(
                PCT_QUANT, rounding=ROUND_HALF_UP
            )
    return pe_ttm, pb, ps_ttm, dividend_yield, total_mv


def synthesize_virtual_today_from_spot(
    spot: Mapping[str, Any] | None,
    latest_db_quote: DailyQuote | None,
) -> tuple[DailyQuoteRecord, datetime | None] | None:
    """将单次批量实时快照（SPOT:{asset_id}）转为只读盘中虚拟当日行；正式日线落库后自动让位。"""
    if not spot:
        return None

    bar_date = parse_trade_date(spot.get("trade_date") or spot.get("timestamp"))
    if bar_date is None:
        return None
    if latest_db_quote is not None and bar_date <= latest_db_quote.trade_date:
        return None

    close_px = to_decimal(spot.get("close"))
    if close_px is None or close_px <= ZERO:
        return None
    close_val = close_px.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
    open_val = (to_decimal(spot.get("open")) or close_val).quantize(
        PRICE_QUANT, rounding=ROUND_HALF_UP
    )
    high_val = max(to_decimal(spot.get("high")) or close_val, close_val).quantize(
        PRICE_QUANT, rounding=ROUND_HALF_UP
    )
    low_val = min(to_decimal(spot.get("low")) or close_val, close_val).quantize(
        PRICE_QUANT, rounding=ROUND_HALF_UP
    )

    # 优先采用腾讯实时快照中的交易所权威前收盘价（除权除息日已自动调整为除权参考价），
    # 避免除权日盘中误用昨日未除权收盘价导致假暴跌与市值错缩
    spot_prev_raw = to_decimal(spot.get("prev_close"))
    spot_prev_valid = (
        spot_prev_raw if (spot_prev_raw is not None and spot_prev_raw > ZERO) else None
    )
    if spot_prev_valid is not None:
        pre_close_val: Decimal | None = spot_prev_valid.quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
    elif latest_db_quote is not None and latest_db_quote.close > ZERO:
        pre_close_val = latest_db_quote.close.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
    else:
        pre_close_val = None

    pct_change_val = (
        ((close_val - pre_close_val) / pre_close_val).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
        if pre_close_val is not None and pre_close_val > ZERO
        else to_decimal(spot.get("change_pct"))
    )

    virtual_adj_factor = latest_db_quote.adj_factor if latest_db_quote is not None else ONE
    if (
        latest_db_quote is not None
        and latest_db_quote.close > ZERO
        and pre_close_val is not None
        and pre_close_val > ZERO
    ):
        rel_diff = abs(latest_db_quote.close - pre_close_val) / latest_db_quote.close
        if rel_diff > Decimal("0.0005"):
            virtual_adj_factor = (
                virtual_adj_factor * (latest_db_quote.close / pre_close_val)
            ).quantize(ADJ_QUANT, rounding=ROUND_HALF_UP)

    pe_ttm, pb, ps_ttm, dividend_yield, total_mv = _scale_valuation_fields(
        latest_db_quote,
        close_val=close_val,
        pre_close_val=pre_close_val,
    )
    if pe_ttm is None:
        pe_ttm = to_decimal(spot.get("pe_ttm"))
    if pb is None:
        pb = to_decimal(spot.get("pb"))
    if total_mv is None:
        total_mv = to_decimal(spot.get("total_market_cap"))

    record = DailyQuoteRecord(
        trade_date=bar_date,
        open=open_val,
        high=high_val,
        low=low_val,
        close=close_val,
        pre_close=pre_close_val,
        volume=to_decimal(spot.get("volume")),
        amount=to_decimal(spot.get("amount")),
        turnover_rate=to_decimal(spot.get("turnover_rate")),
        pct_change=pct_change_val,
        adj_factor=virtual_adj_factor,
        pe_ttm=pe_ttm,
        pb=pb,
        ps_ttm=ps_ttm,
        dividend_yield=dividend_yield,
        total_mv=total_mv,
    )
    as_of_time = _parse_intraday_bar_utc(spot.get("timestamp"))
    return record, as_of_time


def synthesize_virtual_today_record(
    cached_bars: Sequence[Mapping[str, Any]] | None,
    latest_db_quote: DailyQuote | None,
) -> tuple[DailyQuoteRecord, datetime | None] | None:
    """当内存分时存在比数据库更晚的新交易日数据时，合成只读「盘中虚拟当日行」。

    绝不写入数据库；一旦盘后正式收盘日线入库，因 bar_date <= latest_db_quote.trade_date 自动让位。
    """
    today_bars = extract_latest_day_intraday_bars(cached_bars)
    if not today_bars:
        return None

    bar_date = parse_trade_date(today_bars[0].get("timestamp"))
    if bar_date is None:
        return None
    if latest_db_quote is not None and bar_date <= latest_db_quote.trade_date:
        return None

    opens: list[Decimal] = []
    highs: list[Decimal] = []
    lows: list[Decimal] = []
    closes: list[Decimal] = []
    volumes: list[Decimal] = []
    amounts: list[Decimal] = []

    for bar in today_bars:
        close_px = to_decimal(bar.get("price"))
        if close_px is None or close_px <= ZERO:
            continue
        open_px = to_decimal(bar.get("open")) or close_px
        high_px = to_decimal(bar.get("high")) or close_px
        low_px = to_decimal(bar.get("low")) or close_px
        opens.append(open_px)
        highs.append(max(high_px, close_px))
        lows.append(min(low_px, close_px))
        closes.append(close_px)
        if (vol := to_decimal(bar.get("volume"))) is not None and vol >= ZERO:
            volumes.append(vol)
        if (amt := to_decimal(bar.get("amount"))) is not None and amt >= ZERO:
            amounts.append(amt)

    if not closes:
        return None

    open_val = opens[0].quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
    high_val = max(highs).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
    low_val = min(lows).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
    close_val = closes[-1].quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)

    pre_close_val = (
        latest_db_quote.close.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        if latest_db_quote is not None and latest_db_quote.close > ZERO
        else None
    )
    pct_change_val = (
        ((close_val - pre_close_val) / pre_close_val).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
        if pre_close_val is not None and pre_close_val > ZERO
        else None
    )

    volume_val = (
        sum(volumes, ZERO).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if volumes else None
    )
    amount_val = (
        sum(amounts, ZERO).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP) if amounts else None
    )

    pe_ttm, pb, ps_ttm, dividend_yield, total_mv = _scale_valuation_fields(
        latest_db_quote,
        close_val=close_val,
        pre_close_val=pre_close_val,
    )

    record = DailyQuoteRecord(
        trade_date=bar_date,
        open=open_val,
        high=high_val,
        low=low_val,
        close=close_val,
        pre_close=pre_close_val,
        volume=volume_val,
        amount=amount_val,
        turnover_rate=None,
        pct_change=pct_change_val,
        adj_factor=latest_db_quote.adj_factor if latest_db_quote is not None else ONE,
        pe_ttm=pe_ttm,
        pb=pb,
        ps_ttm=ps_ttm,
        dividend_yield=dividend_yield,
        total_mv=total_mv,
    )
    as_of_time = _parse_intraday_bar_utc(today_bars[-1].get("timestamp"))
    return record, as_of_time


def user_meta_orm_to_dto(meta: UserAssetMeta | None) -> UserAssetMetaDTO:
    """将可选 UserAssetMeta ORM 行转换为完整视图（空时返回默认空值）。"""
    if meta is None:
        return UserAssetMetaDTO()
    tags = [
        TagItemDTO(
            label=str(item.get("label", "")),
            color=str(item.get("color", "#3b82f6")),
        )
        for item in (meta.tags or [])
        if isinstance(item, dict) and item.get("label")
    ]
    price_levels: list[PriceLevelDTO] = []
    for raw_lvl in meta.price_levels or []:
        if not isinstance(raw_lvl, dict):
            continue
        parsed_price = to_decimal(raw_lvl.get("price"))
        if parsed_price is None or parsed_price <= ZERO:
            continue
        raw_kind = str(raw_lvl.get("kind", "CUSTOM")).upper()
        kind: Literal["SUPPORT", "RESISTANCE", "CUSTOM"] = (
            raw_kind if raw_kind in ("SUPPORT", "RESISTANCE", "CUSTOM") else "CUSTOM"
        )
        lvl_id = str(raw_lvl.get("id") or f"lvl_{len(price_levels) + 1}")
        price_levels.append(
            PriceLevelDTO(
                id=lvl_id[:64],
                price=parsed_price.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
                label=str(raw_lvl.get("label", ""))[:32],
                kind=kind,
                color=str(raw_lvl.get("color", "#3b82f6"))[:32],
            )
        )
    return UserAssetMetaDTO(
        tags=tags,
        note=meta.note,
        target_buy_price=meta.target_buy_price,
        target_sell_price=meta.target_sell_price,
        alert_rules=list(meta.alert_rules or []),
        price_levels=price_levels,
    )


_OP_MAP: dict[str, Literal["lt", "lte", "gt", "gte"]] = {
    "lt": "lt",
    "<": "lt",
    "lte": "lte",
    "<=": "lte",
    "gt": "gt",
    ">": "gt",
    "gte": "gte",
    ">=": "gte",
}


def evaluate_alerts_for_context(
    context: MetricContext,
    raw_rules: Sequence[dict[str, Any]],
) -> list[TriggeredAlertItemDTO]:
    """统一评估目标价触发及动态指标规则（未知/下线指标平滑输出 UNKNOWN_METRIC）。"""
    valid_configs: list[AlertRuleConfig] = []
    unknown_items: list[TriggeredAlertItemDTO] = []

    for idx, rule in enumerate(raw_rules):
        if not isinstance(rule, dict):
            continue
        enabled = bool(rule.get("enabled", True))
        metric = str(rule.get("metric", "")).strip()
        op_raw = str(rule.get("op") or rule.get("operator") or "").strip().lower()
        op = _OP_MAP.get(op_raw)
        threshold_raw = rule.get("threshold")
        raw_rule_id = rule.get("rule_id") or rule.get("id")
        rule_id = int(raw_rule_id) if isinstance(raw_rule_id, int) else idx + 1
        label = str(rule["label"]) if rule.get("label") else None

        if not metric or threshold_raw is None:
            continue
        try:
            threshold = Decimal(str(threshold_raw))
        except Exception:  # noqa: BLE001
            continue

        if metric_registry.get(metric) is None:
            if enabled:
                unknown_items.append(
                    TriggeredAlertItemDTO(
                        source="RULE",
                        rule_id=rule_id,
                        metric=metric,
                        label=label or f"未知指标规则：{metric}",
                        threshold=threshold,
                        actual=None,
                        status="UNKNOWN_METRIC",
                    )
                )
            continue

        if op is None:
            continue
        valid_configs.append(
            AlertRuleConfig(
                metric=metric,
                operator=op,
                threshold=threshold,
                rule_id=rule_id,
                enabled=enabled,
                label=label,
            )
        )

    evaluated = AlertEvaluator.evaluate(context, valid_configs, registry=metric_registry)
    items: list[TriggeredAlertItemDTO] = []
    for alert in evaluated:
        if alert.source == "TARGET_PRICE":
            source_api: AlertSourceApi = (
                "TARGET_BUY" if alert.metric == "target_buy_price" else "TARGET_SELL"
            )
        else:
            source_api = "RULE"
        items.append(
            TriggeredAlertItemDTO(
                source=source_api,
                rule_id=alert.rule_id,
                metric=alert.metric,
                label=alert.label,
                threshold=alert.threshold,
                actual=alert.actual,
                status="TRIGGERED",
            )
        )
    items.extend(unknown_items)
    return items
