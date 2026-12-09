import type { KlineBar, TradeRecord } from "../../mock-data";

/** 与 kline-generators.ts 的 resampleKlineBars 保持一致的周期归桶键算法。 */
export function getPeriodBucketKey(dateStr: string, period: "1D" | "1W" | "1M"): string {
  if (period === "1D") return dateStr;
  if (period === "1M") return dateStr.slice(0, 7);
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateStr;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export interface CandleTradeGroup {
  barIdx: number;
  barDate: string;
  buys: TradeRecord[];
  sells: TradeRecord[];
}

/**
 * 将个人买卖记录按当前可见 K 线周期归桶聚合，供画布 B/S 标注与浮卡共用。
 */
export function mapTradesToVisibleBars(
  bars: KlineBar[],
  trades: TradeRecord[],
  period: "1D" | "1W" | "1M",
): Map<number, CandleTradeGroup> {
  const result = new Map<number, CandleTradeGroup>();
  if (bars.length === 0 || trades.length === 0) return result;

  const bucketToIdx = new Map<string, number>();
  bars.forEach((bar, idx) => {
    bucketToIdx.set(getPeriodBucketKey(bar.trade_date, period), idx);
  });

  for (const trade of trades) {
    const barIdx = bucketToIdx.get(getPeriodBucketKey(trade.trade_date, period));
    if (barIdx === undefined) continue;
    let group = result.get(barIdx);
    if (!group) {
      group = {
        barIdx,
        barDate: bars[barIdx].trade_date,
        buys: [],
        sells: [],
      };
      result.set(barIdx, group);
    }
    if (trade.side === "BUY") group.buys.push(trade);
    else group.sells.push(trade);
  }

  return result;
}
