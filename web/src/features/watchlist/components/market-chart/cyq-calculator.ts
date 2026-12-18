import type { KlineBar } from "../../mock-data";

export interface CyqBin {
  price: number;
  ratio: number;
  isProfit: boolean;
}

export interface CyqResult {
  tradeDate: string;
  currentPrice: number;
  minPrice: number;
  maxPrice: number;
  maxBinRatio: number;
  profitRatio: number;
  avgCost: number;
  peakPrice: number;
  cost90Low: number;
  cost90High: number;
  concentration90: number;
  cost70Low: number;
  cost70High: number;
  concentration70: number;
  sampleDays: number;
  hasRealTurnover: boolean;
  bins: CyqBin[];
}

export interface CyqOptions {
  bins?: number;
  lookbackDays?: number;
  decayFactor?: number;
}

function medianPositive(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function addTriangularWeights(
  bar: KlineBar,
  minPrice: number,
  step: number,
  binPrices: Float64Array,
  scratch: Float64Array,
): void {
  scratch.fill(0);
  const binCount = binPrices.length;
  const low = Math.min(bar.low, bar.high);
  const high = Math.max(bar.low, bar.high);

  if (high - low <= 1e-6) {
    const idx = Math.max(
      0,
      Math.min(binCount - 1, Math.floor((bar.close - minPrice) / Math.max(step, 1e-6))),
    );
    scratch[idx] = 1;
    return;
  }

  const rawAvg = (bar.open + high + low + bar.close) / 4;
  const avg = Math.max(low + 1e-6, Math.min(high - 1e-6, rawAvg));
  const loBin = Math.max(0, Math.floor((low - minPrice) / step));
  const hiBin = Math.min(binCount - 1, Math.ceil((high - minPrice) / step));

  let weightSum = 0;
  for (let k = loBin; k <= hiBin; k += 1) {
    const p = binPrices[k];
    if (p < low || p > high) continue;
    const h =
      p <= avg ? (p - low) / Math.max(avg - low, 1e-6) : (high - p) / Math.max(high - avg, 1e-6);
    const w = Math.max(0, h);
    scratch[k] = w;
    weightSum += w;
  }

  if (weightSum <= 0) {
    const idx = Math.max(0, Math.min(binCount - 1, Math.floor((avg - minPrice) / step)));
    scratch[idx] = 1;
    return;
  }

  for (let k = loBin; k <= hiBin; k += 1) {
    scratch[k] /= weightSum;
  }
}

/**
 * 基于历史日 K 线价格区间（三角分布）与真实换手率衰减递推，估算目标交易日的 CYQ 筹码分布。
 */
export function calcCyqDistribution(
  allBars: KlineBar[],
  targetIdx: number,
  options?: CyqOptions,
): CyqResult | null {
  if (allBars.length === 0) return null;
  const clampedIdx = Math.max(0, Math.min(allBars.length - 1, targetIdx));
  const binCount = Math.max(24, options?.bins ?? 96);
  const lookbackDays = Math.max(20, options?.lookbackDays ?? 300);
  const decayFactor = options?.decayFactor ?? 1.0;

  const startIdx = Math.max(0, clampedIdx - lookbackDays + 1);
  const sampleDays = clampedIdx - startIdx + 1;
  const targetBar = allBars[clampedIdx];
  const currentPrice = targetBar.close;

  let minLow = Infinity;
  let maxHigh = -Infinity;
  const validTurnovers: number[] = [];

  for (let i = startIdx; i <= clampedIdx; i += 1) {
    const b = allBars[i];
    if (b.low < minLow) minLow = b.low;
    if (b.high > maxHigh) maxHigh = b.high;
    if (b.turnover_rate !== null && b.turnover_rate !== undefined && b.turnover_rate > 0) {
      validTurnovers.push(b.turnover_rate);
    }
  }

  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh)) return null;
  if (maxHigh <= minLow) {
    const pad = Math.max(Math.abs(currentPrice) * 0.02, 0.01);
    minLow -= pad;
    maxHigh += pad;
  }

  const hasRealTurnover = validTurnovers.length >= Math.max(1, Math.floor(sampleDays * 0.5));
  const fallbackTurnover = medianPositive(validTurnovers) ?? 0.015;
  const step = (maxHigh - minLow) / binCount;

  const binPrices = new Float64Array(binCount);
  for (let k = 0; k < binCount; k += 1) {
    binPrices[k] = minLow + (k + 0.5) * step;
  }

  const dist = new Float64Array(binCount);
  const dayWeights = new Float64Array(binCount);

  // 首日初始化为 1.0，后续逐日按换手衰减
  addTriangularWeights(allBars[startIdx], minLow, step, binPrices, dist);

  for (let i = startIdx + 1; i <= clampedIdx; i += 1) {
    const bar = allBars[i];
    const rawTurn =
      bar.turnover_rate !== null && bar.turnover_rate !== undefined && bar.turnover_rate > 0
        ? bar.turnover_rate
        : fallbackTurnover;
    const turnover = Math.min(1, Math.max(0.0005, rawTurn * decayFactor));
    const keep = 1 - turnover;

    addTriangularWeights(bar, minLow, step, binPrices, dayWeights);
    for (let k = 0; k < binCount; k += 1) {
      dist[k] = dist[k] * keep + dayWeights[k] * turnover;
    }
  }

  let total = 0;
  for (let k = 0; k < binCount; k += 1) {
    total += dist[k];
  }
  if (total <= 0) return null;

  let maxBinRatio = 0;
  let peakIdx = 0;
  let profitRatio = 0;
  let avgCost = 0;
  const bins: CyqBin[] = new Array(binCount);

  for (let k = 0; k < binCount; k += 1) {
    const ratio = dist[k] / total;
    const price = binPrices[k];
    const isProfit = price <= currentPrice;
    if (ratio > maxBinRatio) {
      maxBinRatio = ratio;
      peakIdx = k;
    }
    if (isProfit) profitRatio += ratio;
    avgCost += price * ratio;
    bins[k] = { price, ratio, isProfit };
  }

  const quantile = (q: number): number => {
    let cum = 0;
    for (let k = 0; k < binCount; k += 1) {
      cum += bins[k].ratio;
      if (cum >= q) return bins[k].price;
    }
    return binPrices[binCount - 1];
  };

  const cost90Low = quantile(0.05);
  const cost90High = quantile(0.95);
  const cost70Low = quantile(0.15);
  const cost70High = quantile(0.85);

  const concentration90 =
    cost90High + cost90Low > 0
      ? Math.max(0, (cost90High - cost90Low) / (cost90High + cost90Low))
      : 0;
  const concentration70 =
    cost70High + cost70Low > 0
      ? Math.max(0, (cost70High - cost70Low) / (cost70High + cost70Low))
      : 0;

  return {
    tradeDate: targetBar.trade_date,
    currentPrice,
    minPrice: minLow,
    maxPrice: maxHigh,
    maxBinRatio: Math.max(maxBinRatio, 1e-6),
    profitRatio,
    avgCost,
    peakPrice: binPrices[peakIdx],
    cost90Low,
    cost90High,
    concentration90,
    cost70Low,
    cost70High,
    concentration70,
    sampleDays,
    hasRealTurnover,
    bins,
  };
}
