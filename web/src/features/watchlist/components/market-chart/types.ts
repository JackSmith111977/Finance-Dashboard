import type { AssetType, DailyQuoteSnapshot } from "../../mock-data";
import { calcMA } from "./technical-indicators";

export { calcMA };

// 使用索引对应演示序列，组件内直接接收完整的 seed fields（由调用方传入）
export interface ChartAssetSeedInput {
  asset: {
    asset_id: string;
    symbol: string;
    name: string;
    asset_type: AssetType;
    market: "CN" | "HK" | "US";
    exchange: "SSE" | "SZSE" | "BSE";
    pinyin: string;
    report_template: "GENERAL" | "BANK" | "SECURITIES" | "INSURANCE" | "NONE";
    industry_name: string | null;
    currency: "CNY" | "HKD" | "USD";
    list_date: string | null;
    is_active: boolean;
  };
  quote: DailyQuoteSnapshot;
  baseMetrics: Record<string, { value: string | null }>;
}

export type ChartMode = "intraday_1d" | "intraday_5d" | "15m" | "30m" | "60m" | "1D" | "1W" | "1M";
export type AdjustMode = "qfq" | "hfq" | "none";
export type ScaleMode = "linear" | "log";
export type SubpaneIndicator = "NONE" | "MACD" | "RSI" | "KDJ" | "TURNOVER";

export interface CompareOverlayItem {
  assetId: string;
  kind: "asset" | "board";
  name: string;
  symbol: string;
  color: string;
  /** 与当前主图可见窗口逐 bar 对齐的归一化涨跌幅（相对基线），缺失为 null。 */
  pctValues: Array<number | null>;
  /** 窗口内与主标的涨跌幅序列的皮尔逊相关系数 r（样本不足时为 null）。 */
  correlation: number | null;
  /** 对比序列末点涨跌幅。 */
  latestPct: number | null;
  isLoading?: boolean;
}

export function isIntradayLineMode(mode: ChartMode): boolean {
  return mode === "intraday_1d" || mode === "intraday_5d";
}

export function isMinuteKlineMode(mode: ChartMode): boolean {
  return mode === "15m" || mode === "30m" || mode === "60m";
}

export function getMinutePeriodFromMode(mode: ChartMode): 1 | 15 | 30 | 60 {
  if (mode === "15m") return 15;
  if (mode === "30m") return 30;
  if (mode === "60m") return 60;
  return 1;
}

export interface KlineCursorInspection {
  yHigh: number;
  yLow: number;
  visualCrosshairY: number;
  boundState: "UPPER" | "LOWER" | "INSIDE";
  statusLabel: string;
  clampedPosPct: number;
  distFromLow: number;
  distToHigh: number;
  vsPrevClosePct: number;
  vsOpenPct: number;
  amplitudePct: number;
  clampedPrice: number;
}

export const CHART_GEOMETRY = {
  svgW: 900,
  svgH: 380,
  svgHNoVol: 288,
  padL: 14,
  padR: 72,
  plotW: 900 - 14 - 72,
  priceTop: 18,
  priceBottom: 256,
  priceH: 256 - 18,
  volTop: 278,
  volBottom: 348,
  volH: 348 - 278,
} as const;

export function getDefaultVisibleBarsForMode(mode: ChartMode): number {
  switch (mode) {
    case "intraday_1d":
      return 241;
    case "intraday_5d":
      return 1205;
    case "15m":
    case "30m":
    case "60m":
      return 48;
    default:
      return 65;
  }
}
