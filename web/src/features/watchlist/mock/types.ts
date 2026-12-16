export type AssetType = "STOCK" | "ETF" | "INDEX";
export type ReportTemplate = "GENERAL" | "BANK" | "SECURITIES" | "INSURANCE" | "NONE";
export type MetricCategory = "RETURN" | "VALUATION" | "RISK" | "TARGET" | "TECHNICAL";
export type MetricValueType = "PERCENT" | "RATIO" | "PRICE" | "NUMBER";
export type ValuationZone = "UNDERVALUED" | "FAIR" | "OVERVALUED" | "HIGH_YIELD" | "LOW_YIELD";
export type CompareOp = "<=" | ">=" | "<" | ">";
export type TradeSide = "BUY" | "SELL";

export interface TradeRecord {
  id: string;
  asset_id: string;
  side: TradeSide;
  trade_date: string;
  price: string;
  quantity: string | null;
  fee: string | null;
  note: string | null;
  created_at: string;
}

export interface AssetSummary {
  asset_id: string;
  market: "CN" | "HK" | "US";
  exchange: "SSE" | "SZSE" | "BSE";
  symbol: string;
  name: string;
  pinyin: string;
  asset_type: AssetType;
  report_template: ReportTemplate;
  industry_name: string | null;
  currency: "CNY" | "HKD" | "USD";
  list_date: string | null;
  is_active: boolean;
}

export interface DailyQuoteSnapshot {
  trade_date: string;
  open: string;
  high: string;
  low: string;
  close: string;
  prev_close: string;
  change_pct: string;
  volume: string;
  amount: string;
  turnover_rate: string | null;
  pe_ttm: string | null;
  pb: string | null;
  ps_ttm: string | null;
  dividend_yield: string | null;
  total_market_cap: string | null;
}

export interface AlertRule {
  id: string;
  metric: string;
  op: CompareOp;
  value: string;
  enabled: boolean;
  label: string;
}

export interface AssetTag {
  label: string;
  color: string;
}

export type PriceLevelKind = "SUPPORT" | "RESISTANCE" | "CUSTOM";

export interface PriceLevelItem {
  id: string;
  price: string;
  label: string;
  kind: PriceLevelKind;
  color: string;
}

export interface UserAssetMeta {
  tags: AssetTag[];
  note: string | null;
  target_buy_price: string | null;
  target_sell_price: string | null;
  alert_rules: AlertRule[];
  price_levels?: PriceLevelItem[];
}

export interface MetricValueItem {
  value: string | null;
  zone?: ValuationZone | null;
}

export interface TriggeredAlertItem {
  source: "TARGET_BUY" | "TARGET_SELL" | "RULE";
  rule_id?: string;
  metric: string;
  label: string;
  threshold: string;
  actual: string;
  status: "TRIGGERED" | "UNKNOWN_METRIC";
}

export interface WatchlistGroup {
  id: number;
  name: string;
  description: string | null;
  is_default: boolean;
  sort_order: number;
  asset_ids: string[];
  item_count?: number;
}

export interface MetricCatalogItem {
  id: string;
  name: string;
  category: MetricCategory;
  value_type: MetricValueType;
  applicable_types: AssetType[];
  alertable: boolean;
  default_visible: boolean;
  version: string;
}

export interface FreshnessMeta {
  source_mode: "EOD" | "INTRADAY_CACHE" | "STALE_FALLBACK";
  as_of: string;
  as_of_time: string | null;
  is_stale: boolean;
  sync_status: "READY" | "SYNCING" | "DEFERRED";
  retry_after_sec: number | null;
}

export interface OrderBookLevel {
  price: string;
  volume: number;
}

export interface RealtimeSnapshot {
  as_of_time: string | null;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  bid_ask_ratio: string | null;
  bid_ask_diff: number | null;
  outer_vol: number | null;
  inner_vol: number | null;
  volume_ratio: string | null;
  amplitude: string | null;
  limit_up: string | null;
  limit_down: string | null;
  circulating_market_cap: string | null;
  iopv?: string | null;
  premium_rate?: string | null;
  fund_shares?: string | null;
  fund_scale?: string | null;
}

export interface EtfProfile {
  unit_nav: string | null;
  acc_nav: string | null;
  nav_date: string | null;
  nav_change_pct: string | null;
  subscribe_status: string | null;
  redeem_status: string | null;
  fund_type: string | null;
}

export type ConstituentSourceType = "ETF_PCF" | "ETF_QUARTERLY" | "INDEX_WEIGHT";

export interface AssetConstituentItem {
  constituent_asset_id: string | null;
  symbol: string;
  name: string;
  weight: string | null;
  shares: string | null;
  industry_name: string | null;
  latest_price: string | null;
  change_pct: string | null;
  contribution_pct: string | null;
}

export interface IndustryAllocationItem {
  industry_name: string;
  weight: string;
}

export interface AssetConstituentsData {
  asset_id: string;
  asset_type: string;
  source_type: ConstituentSourceType | null;
  source_label: string | null;
  as_of_date: string | null;
  total_count: number;
  top_10_weight: string | null;
  items: AssetConstituentItem[];
  industry_allocation: IndustryAllocationItem[];
}

export interface MarketOverviewData {
  freshness: FreshnessMeta;
  total_amount: string;
  prev_total_amount?: string | null;
  amount_delta?: string | null;
  amount_delta_pct?: string | null;
  breadth: {
    up_count: number;
    flat_count: number;
    down_count: number;
    limit_up_count?: number;
    limit_down_count?: number;
    activity_pct?: string | null;
  };
  indices: Array<{
    asset: AssetSummary;
    quote: DailyQuoteSnapshot;
    sparkline: number[];
  }>;
}

export interface WatchlistRow {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot;
  meta: UserAssetMeta;
  metrics: Record<string, MetricValueItem>;
  triggered_alerts: TriggeredAlertItem[];
}

export interface KlineBar {
  trade_date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  prev_close: number;
  change_pct: number;
  volume: number;
  amount: number;
  turnover_rate?: number | null;
}

export interface IntradayBar {
  bar_time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  amount: number;
  avg_price: number | null;
}

export interface ValuationPoint {
  trade_date: string;
  pe_ttm: number | null;
  pb: number | null;
}

export interface AssetSeed {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot;
  baseMetrics: Record<string, MetricValueItem>;
  peBaseRange?: [number, number];
  pbBaseRange?: [number, number];
  isIndexOverview?: boolean;
}
