"""面向接口的轻量插件注册表底座。

定义后端 5 个核心扩展点（数据源、实时行情、只读券商对账、财务指标规则、量化策略），
V1 通过代码内注册表管理，避免过度复杂的动态沙箱。
"""

from collections.abc import Callable
from typing import Any, Protocol


class DataProvider(Protocol):
    """历史行情、标的主数据与财报数据提供者接口。"""

    provider_id: str

    def fetch_asset_meta(self, asset_id: str) -> dict[str, Any]:
        """拉取单个标的的基础元数据。"""
        ...

    def fetch_daily_quotes(
        self, asset_id: str, start_date: str, end_date: str
    ) -> list[dict[str, Any]]:
        """拉取指定区间的日线行情数据。"""
        ...


class RealtimeProvider(Protocol):
    """盘中实时行情推送接口（预留如银河 MiniQMT xtdata 接入）。"""

    provider_id: str

    def subscribe_quotes(
        self,
        asset_ids: list[str],
        callback: Callable[[dict[str, Any]], None],
    ) -> None:
        """订阅标的实时行情推送回调。"""
        ...


class BrokerSyncProvider(Protocol):
    """券商账户持仓与成交流水只读同步接口（预留如 MiniQMT xttrader 接入）。"""

    provider_id: str

    def fetch_positions(self) -> list[dict[str, Any]]:
        """获取当前证券账户持仓快照（只读）。"""
        ...


class MetricRule(Protocol):
    """财务指标与排雷红旗规则接口。"""

    rule_id: str
    name: str
    description: str

    def compute(self, context: dict[str, Any]) -> dict[str, Any]:
        """基于标准化财务上下文计算指标或排雷状态。"""
        ...


class QuantStrategy(Protocol):
    """可插拔量化策略接口。"""

    strategy_id: str
    name: str

    def generate_signals(self, data: Any, params: dict[str, Any]) -> Any:
        """根据行情或基本面数据生成策略信号。"""
        ...


class PluginRegistry:
    """全局插件注册表容器。"""

    def __init__(self) -> None:
        self.data_providers: dict[str, DataProvider] = {}
        self.realtime_providers: dict[str, RealtimeProvider] = {}
        self.broker_sync_providers: dict[str, BrokerSyncProvider] = {}
        self.metric_rules: dict[str, MetricRule] = {}
        self.quant_strategies: dict[str, QuantStrategy] = {}

    def register_data_provider(self, provider: DataProvider) -> None:
        """注册历史行情与基本面数据源插件。"""
        self.data_providers[provider.provider_id] = provider

    def register_realtime_provider(self, provider: RealtimeProvider) -> None:
        """注册实时行情推送插件。"""
        self.realtime_providers[provider.provider_id] = provider

    def register_broker_sync_provider(self, provider: BrokerSyncProvider) -> None:
        """注册只读券商对账同步插件。"""
        self.broker_sync_providers[provider.provider_id] = provider

    def register_metric_rule(self, rule: MetricRule) -> None:
        """注册财务指标或排雷规则插件。"""
        self.metric_rules[rule.rule_id] = rule

    def register_quant_strategy(self, strategy: QuantStrategy) -> None:
        """注册量化策略插件。"""
        self.quant_strategies[strategy.strategy_id] = strategy


plugin_registry = PluginRegistry()
