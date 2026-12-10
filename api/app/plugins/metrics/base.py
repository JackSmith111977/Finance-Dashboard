"""可插拔指标注册表、指标上下文及指标结果结构定义。"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Literal

from app.modules.market.kline_engine import DailyQuoteRecord, adjust_daily_quotes

MetricCategory = Literal["RETURN", "RISK", "VALUATION", "TARGET", "TECHNICAL"]
MetricValueType = Literal["PERCENT", "NUMBER", "PERCENTILE"]


@dataclass(frozen=True, slots=True)
class MetricValueItem:
    """单个指标在特定标的上的计算输出。"""

    value: Decimal | None
    zone: str | None = None


class MetricContext:
    """惰性缓存前/后复权序列并向指标函数提供统一只读行情视图。"""

    def __init__(
        self,
        *,
        asset_id: str,
        asset_type: str,
        quotes_asc: Sequence[DailyQuoteRecord],
        target_buy_price: Decimal | None = None,
        target_sell_price: Decimal | None = None,
    ) -> None:
        self.asset_id = asset_id
        self.asset_type = asset_type
        self.quotes_asc: tuple[DailyQuoteRecord, ...] = tuple(
            sorted(quotes_asc, key=lambda q: q.trade_date)
        )
        self.target_buy_price = target_buy_price
        self.target_sell_price = target_sell_price
        self._hfq_cache: list[DailyQuoteRecord] | None = None
        self._qfq_cache: list[DailyQuoteRecord] | None = None

    @property
    def latest_raw(self) -> DailyQuoteRecord | None:
        """返回最新交易日的未复权原始日线记录。"""
        return self.quotes_asc[-1] if self.quotes_asc else None

    @property
    def hfq_bars(self) -> list[DailyQuoteRecord]:
        """惰性计算并缓存后复权日线序列（用于收益与回撤计算）。"""
        if self._hfq_cache is None:
            self._hfq_cache = adjust_daily_quotes(self.quotes_asc, "hfq")
        return self._hfq_cache

    @property
    def qfq_bars(self) -> list[DailyQuoteRecord]:
        """惰性计算并缓存前复权日线序列（用于技术均线与价位区间对比）。"""
        if self._qfq_cache is None:
            self._qfq_cache = adjust_daily_quotes(self.quotes_asc, "qfq")
        return self._qfq_cache


MetricComputeFn = Callable[[MetricContext], MetricValueItem]


@dataclass(frozen=True, slots=True)
class MetricDefinition:
    """可插拔指标插件元信息与计算入口定义。"""

    id: str
    name: str
    category: MetricCategory
    value_type: MetricValueType
    required_days: int
    applicable_types: tuple[str, ...]
    compute: MetricComputeFn
    params: dict[str, str | int] = field(default_factory=dict)
    alertable: bool = True
    default_visible: bool = False
    version: str = "1.0.0"

    def to_catalog_dict(self) -> dict[str, object]:
        """转换为 /metrics/catalog 接口契约字典。"""
        return {
            "id": self.id,
            "name": self.name,
            "category": self.category,
            "value_type": self.value_type,
            "params": dict(self.params),
            "applicable_types": list(self.applicable_types),
            "required_days": self.required_days,
            "alertable": self.alertable,
            "default_visible": self.default_visible,
            "version": self.version,
        }


class MetricRegistry:
    """支持运行时动态注册、注销、按需计算与目录发现的指标注册中心。"""

    def __init__(self) -> None:
        self._metrics: dict[str, MetricDefinition] = {}

    def register(self, definition: MetricDefinition, *, replace: bool = True) -> None:
        """注册指标定义；默认允许以同 id 覆盖升级版本。"""
        if not replace and definition.id in self._metrics:
            raise ValueError(f"指标 id 已存在：{definition.id}")
        self._metrics[definition.id] = definition

    def unregister(self, metric_id: str) -> bool:
        """动态移除指定指标；存在则返回 True。"""
        return self._metrics.pop(metric_id, None) is not None

    def get(self, metric_id: str) -> MetricDefinition | None:
        """按 id 获取已注册指标定义。"""
        return self._metrics.get(metric_id)

    def list_catalog(self, *, asset_type: str | None = None) -> list[dict[str, object]]:
        """返回指标目录元数据；可按资产类型过滤适用指标。"""
        items: list[dict[str, object]] = []
        for metric in self._metrics.values():
            if asset_type is not None and asset_type not in metric.applicable_types:
                continue
            items.append(metric.to_catalog_dict())
        return items

    def max_required_days(
        self,
        metric_ids: Sequence[str] | None = None,
        *,
        asset_type: str | None = None,
    ) -> int:
        """计算所请求指标集所需的最大历史日线窗口天数。"""
        target_defs: list[MetricDefinition]
        if metric_ids is None:
            target_defs = list(self._metrics.values())
        else:
            target_defs = [self._metrics[mid] for mid in metric_ids if mid in self._metrics]
        if asset_type is not None:
            target_defs = [m for m in target_defs if asset_type in m.applicable_types]
        if not target_defs:
            return 0
        return max(m.required_days for m in target_defs)

    def compute_metrics(
        self,
        context: MetricContext,
        metric_ids: Sequence[str] | None = None,
    ) -> dict[str, MetricValueItem]:
        """在指定行情上下文上批量计算目标指标并保留未适用项为 None。"""
        ids = list(metric_ids) if metric_ids is not None else list(self._metrics.keys())
        output: dict[str, MetricValueItem] = {}
        for mid in ids:
            metric = self._metrics.get(mid)
            if metric is None or context.asset_type not in metric.applicable_types:
                output[mid] = MetricValueItem(value=None, zone=None)
                continue
            output[mid] = metric.compute(context)
        return output
