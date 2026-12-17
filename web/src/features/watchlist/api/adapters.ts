import type {
  ApiSchemas,
  AssetConstituentsResponse,
  AssetDetailResponse,
  AssetIntradayResponse,
  AssetKlineResponse,
  EtfProfileDTO,
  MarketOverviewResponse,
  RealtimeSnapshotDTO,
  TradeRecordDTO,
  UserAssetMetaDTO,
  WatchlistGroupDTO,
  WatchlistQueryResponse,
} from "@/lib/api/client";

import type {
  AlertRule,
  AssetConstituentsData,
  AssetSummary,
  AssetType,
  CompareOp,
  DailyQuoteSnapshot,
  EtfProfile,
  FreshnessMeta,
  IntradayBar,
  KlineBar,
  MarketOverviewData,
  MetricCatalogItem,
  MetricValueItem,
  PriceLevelItem,
  PriceLevelKind,
  RealtimeSnapshot,
  ReportTemplate,
  TradeRecord,
  TriggeredAlertItem,
  UserAssetMeta,
  ValuationPoint,
  ValuationZone,
  WatchlistGroup,
  WatchlistRow,
} from "../mock-data";

type ApiAssetSummary = ApiSchemas["AssetSummaryDTO"];
type ApiDailyQuote = ApiSchemas["DailyQuoteDTO"];
type ApiFreshness = ApiSchemas["FreshnessMeta"];
type ApiTriggeredAlert = ApiSchemas["TriggeredAlertItemDTO"];
type ApiMetricCatalogItem = ApiSchemas["MetricCatalogItem"];
type ApiWatchlistQueryRow = ApiSchemas["WatchlistQueryRow"];

function normalizeExchange(ex?: string | null): AssetSummary["exchange"] {
  if (ex === "SZSE" || ex === "BSE") return ex;
  return "SSE";
}

function normalizeMarket(market?: string | null): AssetSummary["market"] {
  if (market === "HK" || market === "US") return market;
  return "CN";
}

function normalizeAssetType(t?: string | null): AssetType {
  if (t === "ETF" || t === "INDEX") return t;
  return "STOCK";
}

function normalizeCurrency(c?: string | null): AssetSummary["currency"] {
  if (c === "HKD" || c === "USD") return c;
  return "CNY";
}

function normalizeReportTemplate(tpl?: string | null): ReportTemplate {
  if (tpl === "GENERAL" || tpl === "BANK" || tpl === "SECURITIES" || tpl === "INSURANCE") {
    return tpl;
  }
  return "NONE";
}

function normalizeCompareOp(raw: unknown): CompareOp {
  const s = String(raw ?? "").trim();
  if (s === "<=" || s === "lte") return "<=";
  if (s === ">=" || s === "gte") return ">=";
  if (s === "<" || s === "lt") return "<";
  return ">";
}

function normalizeZone(zone?: string | null): ValuationZone | null {
  if (
    zone === "UNDERVALUED" ||
    zone === "FAIR" ||
    zone === "OVERVALUED" ||
    zone === "HIGH_YIELD" ||
    zone === "LOW_YIELD"
  ) {
    return zone;
  }
  return null;
}

export function adaptFreshness(f: ApiFreshness): FreshnessMeta {
  return {
    source_mode: f.source_mode,
    as_of: f.as_of ?? "",
    as_of_time: f.as_of_time ?? null,
    is_stale: f.is_stale ?? false,
    sync_status: f.sync_status ?? "READY",
    retry_after_sec: f.retry_after_sec ?? null,
  };
}

export function adaptAssetSummary(
  dto: ApiAssetSummary,
  extra?: {
    industry_name?: string | null;
    list_date?: string | null;
    report_template?: string | null;
  },
): AssetSummary {
  return {
    asset_id: dto.asset_id,
    market: normalizeMarket(dto.market),
    exchange: normalizeExchange(dto.exchange),
    symbol: dto.symbol,
    name: dto.name,
    pinyin: "",
    asset_type: normalizeAssetType(dto.asset_type),
    report_template: normalizeReportTemplate(extra?.report_template),
    industry_name: extra?.industry_name ?? dto.industry_name ?? null,
    currency: normalizeCurrency(dto.currency),
    list_date: extra?.list_date ?? null,
    is_active: dto.is_active ?? true,
  };
}

export function adaptDailyQuote(dto: ApiDailyQuote | null | undefined): DailyQuoteSnapshot {
  if (!dto) {
    return {
      trade_date: new Date().toISOString().slice(0, 10),
      open: "0",
      high: "0",
      low: "0",
      close: "0",
      prev_close: "0",
      change_pct: "0",
      volume: "0",
      amount: "0",
      turnover_rate: null,
      pe_ttm: null,
      pb: null,
      ps_ttm: null,
      dividend_yield: null,
      total_market_cap: null,
    };
  }
  return {
    trade_date: dto.trade_date,
    open: dto.open ?? dto.close,
    high: dto.high ?? dto.close,
    low: dto.low ?? dto.close,
    close: dto.close,
    prev_close: dto.prev_close ?? dto.close,
    change_pct: dto.change_pct ?? "0",
    volume: dto.volume ?? "0",
    amount: dto.amount ?? "0",
    turnover_rate: dto.turnover_rate ?? null,
    pe_ttm: dto.pe_ttm ?? null,
    pb: dto.pb ?? null,
    ps_ttm: dto.ps_ttm ?? null,
    dividend_yield: dto.dividend_yield ?? null,
    total_market_cap: dto.total_market_cap ?? null,
  };
}

export function adaptUserAssetMeta(dto: UserAssetMetaDTO | null | undefined): UserAssetMeta {
  if (!dto) {
    return {
      tags: [],
      note: null,
      target_buy_price: null,
      target_sell_price: null,
      alert_rules: [],
      price_levels: [],
    };
  }
  const rules: AlertRule[] = (dto.alert_rules ?? []).map((raw, idx) => ({
    id: String(raw.rule_id ?? raw.id ?? `rule_${idx + 1}`),
    metric: String(raw.metric ?? ""),
    op: normalizeCompareOp(raw.op ?? raw.operator),
    value: String(raw.threshold ?? raw.value ?? "0"),
    enabled: raw.enabled !== false,
    label: String(raw.label ?? raw.metric ?? "指标提醒"),
  }));

  const priceLevels: PriceLevelItem[] = (dto.price_levels ?? []).map((lvl, idx) => {
    const rawKind = String(lvl.kind ?? "CUSTOM").toUpperCase();
    const kind: PriceLevelKind =
      rawKind === "SUPPORT" || rawKind === "RESISTANCE" ? rawKind : "CUSTOM";
    return {
      id: lvl.id || `lvl_${idx + 1}`,
      price: lvl.price,
      label: lvl.label ?? "",
      kind,
      color: lvl.color ?? "#3b82f6",
    };
  });

  return {
    tags: (dto.tags ?? []).map((t) => ({ label: t.label, color: t.color ?? "#3b82f6" })),
    note: dto.note ?? null,
    target_buy_price: dto.target_buy_price ?? null,
    target_sell_price: dto.target_sell_price ?? null,
    alert_rules: rules,
    price_levels: priceLevels,
  };
}

export function serializeAlertRulesForApi(rules: AlertRule[]): Record<string, unknown>[] {
  return rules.map((r, idx) => ({
    rule_id: idx + 1,
    metric: r.metric,
    op: r.op,
    threshold: r.value,
    enabled: r.enabled,
    label: r.label,
  }));
}

export function adaptTriggeredAlerts(
  alerts: ApiTriggeredAlert[] | undefined,
): TriggeredAlertItem[] {
  return (alerts ?? []).map((a) => ({
    source: a.source,
    rule_id: a.rule_id !== null && a.rule_id !== undefined ? String(a.rule_id) : undefined,
    metric: a.metric,
    label: a.label,
    threshold: a.threshold,
    actual: a.actual ?? "--",
    status: a.status ?? "TRIGGERED",
  }));
}

export function adaptMetricsMap(
  raw: Record<string, ApiSchemas["MetricValueDTO"]> | undefined,
): Record<string, MetricValueItem> {
  const result: Record<string, MetricValueItem> = {};
  if (!raw) return result;
  for (const [k, v] of Object.entries(raw)) {
    result[k] = {
      value: v.value ?? null,
      zone: normalizeZone(v.zone),
    };
  }
  return result;
}

export function adaptWatchlistGroup(
  dto: WatchlistGroupDTO,
  assetIds: string[] = [],
): WatchlistGroup {
  return {
    id: dto.id,
    name: dto.name,
    description: dto.description ?? null,
    is_default: dto.is_default ?? false,
    sort_order: dto.sort_order ?? 0,
    asset_ids: assetIds,
  };
}

export interface AdaptedWatchlistRowItem {
  row: WatchlistRow;
  sparkline: number[];
  hasQuote: boolean;
  isSparklineLoading: boolean;
}

export function adaptWatchlistQueryRow(dto: ApiWatchlistQueryRow): AdaptedWatchlistRowItem {
  return {
    row: {
      asset: adaptAssetSummary(dto.asset),
      quote: adaptDailyQuote(dto.quote),
      meta: adaptUserAssetMeta(dto.meta),
      metrics: adaptMetricsMap(dto.metrics),
      triggered_alerts: adaptTriggeredAlerts(dto.triggered_alerts),
    },
    sparkline: (dto.sparkline ?? []).map((s) => Number(s)).filter((n) => Number.isFinite(n)),
    hasQuote: Boolean(dto.quote),
    isSparklineLoading: dto.sparkline === null || dto.sparkline === undefined,
  };
}

export function adaptWatchlistQueryResponse(resp: WatchlistQueryResponse): {
  rows: AdaptedWatchlistRowItem[];
  freshness: FreshnessMeta;
} {
  return {
    rows: (resp.items ?? []).map(adaptWatchlistQueryRow),
    freshness: adaptFreshness(resp.freshness),
  };
}

export function adaptMarketOverview(resp: MarketOverviewResponse): MarketOverviewData {
  return {
    freshness: adaptFreshness(resp.freshness),
    total_amount: resp.total_amount ?? "0",
    prev_total_amount: resp.prev_total_amount ?? null,
    amount_delta: resp.amount_delta ?? null,
    amount_delta_pct: resp.amount_delta_pct ?? null,
    breadth: {
      up_count: resp.breadth.up_count ?? 0,
      flat_count: resp.breadth.flat_count ?? 0,
      down_count: resp.breadth.down_count ?? 0,
      limit_up_count: resp.breadth.limit_up_count ?? 0,
      limit_down_count: resp.breadth.limit_down_count ?? 0,
      activity_pct: resp.breadth.activity_pct ?? null,
    },
    indices: (resp.indices ?? []).map((item) => ({
      asset: adaptAssetSummary(item.asset),
      quote: adaptDailyQuote(item.quote),
      sparkline: (item.sparkline ?? []).map((s) => Number(s)).filter((n) => Number.isFinite(n)),
    })),
  };
}

export function adaptKlineBars(resp: AssetKlineResponse): KlineBar[] {
  return (resp.bars ?? []).map((b) => {
    const close = Number(b.close);
    const prevClose = b.prev_close ? Number(b.prev_close) : close;
    return {
      trade_date: b.trade_date,
      open: Number(b.open),
      high: Number(b.high),
      low: Number(b.low),
      close,
      prev_close: prevClose,
      change_pct: b.change_pct ? Number(b.change_pct) : 0,
      volume: b.volume ? Number(b.volume) : 0,
      amount: b.amount ? Number(b.amount) : 0,
      turnover_rate: b.turnover_rate ? Number(b.turnover_rate) : null,
    };
  });
}

export function adaptKlineToValuationPoints(resp: AssetKlineResponse): ValuationPoint[] {
  return (resp.bars ?? []).map((b) => ({
    trade_date: b.trade_date,
    pe_ttm: b.pe_ttm ? Number(b.pe_ttm) : null,
    pb: b.pb ? Number(b.pb) : null,
  }));
}

export function adaptIntradayResponse(resp: AssetIntradayResponse): {
  prevClose: number;
  bars: IntradayBar[];
} {
  const bars: IntradayBar[] = (resp.bars ?? []).map((b) => ({
    bar_time: b.bar_time,
    open: Number(b.open),
    high: Number(b.high),
    low: Number(b.low),
    close: Number(b.close),
    volume: b.volume ? Number(b.volume) : 0,
    amount: b.amount ? Number(b.amount) : 0,
    avg_price: b.avg_price ? Number(b.avg_price) : null,
  }));
  const fallbackPrev = bars[0]?.open ?? 0;
  return {
    prevClose: resp.prev_close ? Number(resp.prev_close) : fallbackPrev,
    bars,
  };
}

export function adaptTradeRecord(dto: TradeRecordDTO): TradeRecord {
  return {
    id: String(dto.id),
    asset_id: dto.asset_id,
    side: dto.side,
    trade_date: dto.trade_date,
    price: dto.price,
    quantity: dto.quantity ?? null,
    fee: dto.fee ?? null,
    note: dto.note ?? null,
    created_at: dto.created_at,
  };
}

export function adaptMetricCatalogItem(dto: ApiMetricCatalogItem): MetricCatalogItem {
  const category =
    dto.category === "VALUATION" ||
    dto.category === "RISK" ||
    dto.category === "TARGET" ||
    dto.category === "TECHNICAL"
      ? dto.category
      : "RETURN";
  const valueType =
    dto.value_type === "RATIO" || dto.value_type === "PRICE" || dto.value_type === "NUMBER"
      ? dto.value_type
      : "PERCENT";

  return {
    id: dto.id,
    name: dto.name,
    category,
    value_type: valueType,
    applicable_types: (dto.applicable_types ?? []).map(normalizeAssetType),
    alertable: dto.alertable,
    default_visible: dto.default_visible,
    version: dto.version,
  };
}

export function adaptRealtimeSnapshot(
  dto: RealtimeSnapshotDTO | null | undefined,
): RealtimeSnapshot | null {
  if (!dto) return null;
  return {
    as_of_time: dto.as_of_time ?? null,
    bids: (dto.bids ?? []).map((lvl) => ({ price: lvl.price, volume: lvl.volume })),
    asks: (dto.asks ?? []).map((lvl) => ({ price: lvl.price, volume: lvl.volume })),
    bid_ask_ratio: dto.bid_ask_ratio ?? null,
    bid_ask_diff: dto.bid_ask_diff ?? null,
    outer_vol: dto.outer_vol ?? null,
    inner_vol: dto.inner_vol ?? null,
    volume_ratio: dto.volume_ratio ?? null,
    amplitude: dto.amplitude ?? null,
    limit_up: dto.limit_up ?? null,
    limit_down: dto.limit_down ?? null,
    circulating_market_cap: dto.circulating_market_cap ?? null,
    iopv: dto.iopv ?? null,
    premium_rate: dto.premium_rate ?? null,
    fund_shares: dto.fund_shares ?? null,
    fund_scale: dto.fund_scale ?? null,
  };
}

export function adaptEtfProfile(dto: EtfProfileDTO | null | undefined): EtfProfile | null {
  if (!dto) return null;
  return {
    unit_nav: dto.unit_nav ?? null,
    acc_nav: dto.acc_nav ?? null,
    nav_date: dto.nav_date ?? null,
    nav_change_pct: dto.nav_change_pct ?? null,
    subscribe_status: dto.subscribe_status ?? null,
    redeem_status: dto.redeem_status ?? null,
    fund_type: dto.fund_type ?? null,
  };
}

export function adaptAssetConstituents(resp: AssetConstituentsResponse): AssetConstituentsData {
  return {
    asset_id: resp.asset_id,
    asset_type: resp.asset_type,
    source_type: resp.source_type ?? null,
    source_label: resp.source_label ?? null,
    as_of_date: resp.as_of_date ?? null,
    total_count: resp.total_count ?? 0,
    top_10_weight: resp.top_10_weight ?? null,
    items: (resp.items ?? []).map((item) => ({
      constituent_asset_id: item.constituent_asset_id ?? null,
      symbol: item.symbol,
      name: item.name,
      weight: item.weight ?? null,
      shares: item.shares ?? null,
      industry_name: item.industry_name ?? null,
      latest_price: item.latest_price ?? null,
      change_pct: item.change_pct ?? null,
      contribution_pct: item.contribution_pct ?? null,
    })),
    industry_allocation: (resp.industry_allocation ?? []).map((ind) => ({
      industry_name: ind.industry_name,
      weight: ind.weight,
    })),
  };
}

export function adaptDetailResponse(resp: AssetDetailResponse): {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot;
  meta: UserAssetMeta;
  metrics: Record<string, MetricValueItem>;
  triggered_alerts: TriggeredAlertItem[];
  watchlist_ids: number[];
  freshness: FreshnessMeta;
  realtime_snapshot: RealtimeSnapshot | null;
  etf_profile: EtfProfile | null;
} {
  return {
    asset: adaptAssetSummary(resp.asset, {
      industry_name: resp.meta.industry_name,
      list_date: resp.meta.list_date,
      report_template: resp.meta.report_template,
    }),
    quote: adaptDailyQuote(resp.latest_quote),
    meta: adaptUserAssetMeta(resp.meta.user_meta),
    metrics: adaptMetricsMap(resp.metrics),
    triggered_alerts: adaptTriggeredAlerts(resp.triggered_alerts),
    watchlist_ids: resp.watchlist_ids ?? [],
    freshness: adaptFreshness(resp.freshness),
    realtime_snapshot: adaptRealtimeSnapshot(resp.realtime_snapshot),
    etf_profile: adaptEtfProfile(resp.etf_profile),
  };
}
