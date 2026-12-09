import type { AssetType, DailyQuoteSnapshot } from "../../mock-data";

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

export type ChartMode = "intraday_1d" | "intraday_5d" | "1D" | "1W" | "1M";
export type AdjustMode = "qfq" | "hfq" | "none";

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
      return 121;
    case "intraday_5d":
      return 240;
    default:
      return 65;
  }
}

export function calcMA(closes: number[], period: number): Array<number | null> {
  return closes.map((_, idx) => {
    if (idx + 1 < period) return null;
    let sum = 0;
    for (let j = idx - period + 1; j <= idx; j += 1) {
      sum += closes[j];
    }
    return sum / period;
  });
}
