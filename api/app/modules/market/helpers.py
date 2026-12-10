"""行情域共享 ORM/DTO 转换、指标上下文构建与提醒契约映射辅助函数。"""

from __future__ import annotations

from collections.abc import Sequence
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr
from app.modules.assets.models import Asset
from app.modules.market.kline_engine import DailyQuoteRecord
from app.modules.market.models import DailyQuote
from app.modules.watchlist.models import UserAssetMeta
from app.plugins.metrics import AlertEvaluator, AlertRuleConfig, MetricContext, metric_registry
from app.plugins.providers.normalizers import compute_adj_aware_prev_close_and_pct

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
    currency: str = "CNY"
    is_active: bool = True


class DailyQuoteDTO(BaseModel):
    """最新日线行情与估值快照模型。"""

    trade_date: str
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


class UserAssetMetaDTO(BaseModel):
    """用户观测元数据只读视图模型。"""

    tags: list[TagItemDTO] = Field(default_factory=list)
    note: str | None = None
    target_buy_price: DecimalStr | None = None
    target_sell_price: DecimalStr | None = None
    alert_rules: list[dict[str, Any]] = Field(default_factory=list)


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
    return UserAssetMetaDTO(
        tags=tags,
        note=meta.note,
        target_buy_price=meta.target_buy_price,
        target_sell_price=meta.target_sell_price,
        alert_rules=list(meta.alert_rules or []),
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
