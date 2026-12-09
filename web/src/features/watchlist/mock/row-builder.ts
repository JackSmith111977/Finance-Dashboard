import { DEMO_METRIC_CATALOG } from "./catalog";
import type {
  AssetSeed,
  CompareOp,
  MetricValueItem,
  TriggeredAlertItem,
  UserAssetMeta,
  WatchlistRow,
} from "./types";

const EMPTY_META: UserAssetMeta = {
  tags: [],
  note: null,
  target_buy_price: null,
  target_sell_price: null,
  alert_rules: [],
};

function compareNum(actual: number, op: CompareOp, threshold: number): boolean {
  switch (op) {
    case "<=":
      return actual <= threshold;
    case ">=":
      return actual >= threshold;
    case "<":
      return actual < threshold;
    case ">":
      return actual > threshold;
  }
}

/** 根据当前行情与用户元信息实时计算目标价偏离与触发提醒列表（对齐 calculations.md）。 */
export function buildWatchlistRow(seed: AssetSeed, customMeta?: UserAssetMeta): WatchlistRow {
  const meta: UserAssetMeta = customMeta
    ? {
        ...customMeta,
        tags: customMeta.tags.map((t) => ({ ...t })),
        alert_rules: customMeta.alert_rules.map((r) => ({ ...r })),
      }
    : { ...EMPTY_META };

  const metrics: Record<string, MetricValueItem> = { ...seed.baseMetrics };
  const closeNum = Number(seed.quote.close);
  const triggered_alerts: TriggeredAlertItem[] = [];

  if (meta.target_buy_price && Number(meta.target_buy_price) > 0) {
    const buyTarget = Number(meta.target_buy_price);
    const gap = (closeNum - buyTarget) / buyTarget;
    metrics.buy_gap_pct = { value: gap.toFixed(4) };
    if (closeNum <= buyTarget) {
      triggered_alerts.push({
        source: "TARGET_BUY",
        metric: "close",
        label: "进入目标买价区间",
        threshold: meta.target_buy_price,
        actual: seed.quote.close,
        status: "TRIGGERED",
      });
    }
  } else {
    metrics.buy_gap_pct = { value: null };
  }

  if (meta.target_sell_price && Number(meta.target_sell_price) > 0) {
    const sellTarget = Number(meta.target_sell_price);
    if (closeNum >= sellTarget) {
      triggered_alerts.push({
        source: "TARGET_SELL",
        metric: "close",
        label: "触达目标止盈/警戒价",
        threshold: meta.target_sell_price,
        actual: seed.quote.close,
        status: "TRIGGERED",
      });
    }
  }

  const rawMetricLookup: Record<string, string | null> = {
    close: seed.quote.close,
    change_pct: seed.quote.change_pct,
    pe_ttm: seed.quote.pe_ttm,
    pb: seed.quote.pb,
    ps_ttm: seed.quote.ps_ttm,
    dividend_yield: seed.quote.dividend_yield,
  };

  const knownIds = new Set(DEMO_METRIC_CATALOG.map((m) => m.id));

  for (const rule of meta.alert_rules) {
    if (!rule.enabled) continue;
    const isKnown = rule.metric in rawMetricLookup || knownIds.has(rule.metric);
    if (!isKnown) {
      triggered_alerts.push({
        source: "RULE",
        rule_id: rule.id,
        metric: rule.metric,
        label: rule.label || rule.metric,
        threshold: rule.value,
        actual: "-",
        status: "UNKNOWN_METRIC",
      });
      continue;
    }
    const actualStr =
      rule.metric in rawMetricLookup
        ? rawMetricLookup[rule.metric]
        : (metrics[rule.metric]?.value ?? null);
    if (actualStr === null) continue;
    const actualNum = Number(actualStr);
    const thresholdNum = Number(rule.value);
    if (Number.isNaN(actualNum) || Number.isNaN(thresholdNum)) continue;
    if (compareNum(actualNum, rule.op, thresholdNum)) {
      triggered_alerts.push({
        source: "RULE",
        rule_id: rule.id,
        metric: rule.metric,
        label: rule.label || rule.metric,
        threshold: rule.value,
        actual: actualStr,
        status: "TRIGGERED",
      });
    }
  }

  return {
    asset: seed.asset,
    quote: seed.quote,
    meta,
    metrics,
    triggered_alerts,
  };
}
