"""价格目标与动态指标预警统一评估引擎。"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from app.plugins.metrics.base import MetricContext, MetricRegistry
from app.plugins.metrics.builtin import metric_registry

AlertOperator = Literal["lt", "lte", "gt", "gte"]
AlertSource = Literal["TARGET_PRICE", "METRIC_RULE"]


@dataclass(frozen=True, slots=True)
class AlertRuleConfig:
    """单条自定义指标阈值提醒规则配置。"""

    metric: str
    operator: AlertOperator
    threshold: Decimal
    rule_id: int | None = None
    enabled: bool = True
    label: str | None = None


@dataclass(frozen=True, slots=True)
class TriggeredAlertDTO:
    """触发态预警结果输出，直接映射接口契约 TriggeredAlertItem。"""

    source: AlertSource
    rule_id: int | None
    metric: str
    label: str
    threshold: Decimal
    actual: Decimal
    status: Literal["TRIGGERED"] = "TRIGGERED"


def _compare_operator(actual: Decimal, operator: AlertOperator, threshold: Decimal) -> bool:
    if operator == "lt":
        return actual < threshold
    if operator == "lte":
        return actual <= threshold
    if operator == "gt":
        return actual > threshold
    return actual >= threshold


class AlertEvaluator:
    """统一评估自选标的的目标价触发与插件指标阈值规则。"""

    @staticmethod
    def evaluate(
        context: MetricContext,
        rules: Sequence[AlertRuleConfig] = (),
        registry: MetricRegistry = metric_registry,
    ) -> list[TriggeredAlertDTO]:
        """按未复权目标价与已启用的指标规则计算所有当前命中预警。"""
        triggered: list[TriggeredAlertDTO] = []
        latest = context.latest_raw

        if latest is not None:
            if context.target_buy_price is not None and latest.close <= context.target_buy_price:
                triggered.append(
                    TriggeredAlertDTO(
                        source="TARGET_PRICE",
                        rule_id=None,
                        metric="target_buy_price",
                        label="触及买入目标价",
                        threshold=context.target_buy_price,
                        actual=latest.close,
                    )
                )
            if context.target_sell_price is not None and latest.close >= context.target_sell_price:
                triggered.append(
                    TriggeredAlertDTO(
                        source="TARGET_PRICE",
                        rule_id=None,
                        metric="target_sell_price",
                        label="触及卖出目标价",
                        threshold=context.target_sell_price,
                        actual=latest.close,
                    )
                )

        active_rules = [r for r in rules if r.enabled]
        if not active_rules:
            return triggered

        metric_ids = list({r.metric for r in active_rules})
        computed = registry.compute_metrics(context, metric_ids)

        for rule in active_rules:
            metric_def = registry.get(rule.metric)
            if metric_def is None or not metric_def.alertable:
                continue
            item = computed.get(rule.metric)
            if item is None or item.value is None:
                continue
            if _compare_operator(item.value, rule.operator, rule.threshold):
                triggered.append(
                    TriggeredAlertDTO(
                        source="METRIC_RULE",
                        rule_id=rule.rule_id,
                        metric=rule.metric,
                        label=rule.label or f"{metric_def.name}触发提醒",
                        threshold=rule.threshold,
                        actual=item.value,
                    )
                )

        return triggered
