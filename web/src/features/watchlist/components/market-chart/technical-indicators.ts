import type { IntradayBar, KlineBar } from "../../mock-data";

export interface BollResult {
  upper: Array<number | null>;
  mid: Array<number | null>;
  lower: Array<number | null>;
}

export interface MacdResult {
  dif: Array<number | null>;
  dea: Array<number | null>;
  hist: Array<number | null>;
}

export interface KdjResult {
  k: Array<number | null>;
  d: Array<number | null>;
  j: Array<number | null>;
}

export interface RsiResult {
  rsi6: Array<number | null>;
  rsi12: Array<number | null>;
  rsi24: Array<number | null>;
}

export interface RangeMeasureStats {
  startIdx: number;
  endIdx: number;
  startDate: string;
  endDate: string;
  tradingBars: number;
  startPrice: number;
  endPrice: number;
  changeAmount: number;
  changePct: number;
  highPrice: number;
  lowPrice: number;
  amplitudePct: number;
  maxDrawdownPct: number;
  vwap: number | null;
  isAdjustedVwap: boolean;
  totalVolume: number;
  totalAmount: number;
  totalTurnoverPct: number | null;
}

/** 简单移动平均（SMA）。 */
export function calcMA(values: number[], period: number): Array<number | null> {
  if (period <= 0) return values.map(() => null);
  let sum = 0;
  return values.map((val, idx) => {
    sum += val - (idx >= period ? values[idx - period] : 0);
    return idx + 1 < period ? null : sum / period;
  });
}

/** 指数移动平均（EMA）。 */
export function calcEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i += 1) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

/** 布林带 BOLL(20, 2)。 */
export function calcBOLL(closes: number[], period = 20, mult = 2): BollResult {
  const mid = calcMA(closes, period);
  const upper: Array<number | null> = [];
  const lower: Array<number | null> = [];

  for (let i = 0; i < closes.length; i += 1) {
    const m = mid[i];
    if (m === null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    let sqSum = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const diff = closes[j] - m;
      sqSum += diff * diff;
    }
    const std = Math.sqrt(sqSum / period);
    upper.push(m + mult * std);
    lower.push(m - mult * std);
  }
  return { upper, mid, lower };
}

/** MACD(12, 26, 9)，能量柱采用标准 A 股 2*(DIF-DEA) 口径。 */
export function calcMACD(closes: number[], fast = 12, slow = 26, signal = 9): MacdResult {
  if (closes.length === 0) return { dif: [], dea: [], hist: [] };
  const emaFast = calcEMA(closes, fast);
  const emaSlow = calcEMA(closes, slow);
  const rawDif = emaFast.map((f, i) => f - emaSlow[i]);
  const rawDea = calcEMA(rawDif, signal);
  const dif: Array<number | null> = [];
  const dea: Array<number | null> = [];
  const hist: Array<number | null> = [];

  for (let i = 0; i < closes.length; i += 1) {
    if (i < 1) {
      dif.push(null);
      dea.push(null);
      hist.push(null);
    } else {
      const d = rawDif[i];
      const e = rawDea[i];
      dif.push(d);
      dea.push(e);
      hist.push((d - e) * 2);
    }
  }
  return { dif, dea, hist };
}

/** 单周期 Wilder RSI。 */
export function calcSingleRSI(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = closes.map(() => null);
  if (closes.length <= period) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) avgGain += diff;
    else avgLoss += -diff;
  }
  avgGain /= period;
  avgLoss /= period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/** 经典三线 RSI(6, 12, 24)。 */
export function calcRSI(closes: number[]): RsiResult {
  return {
    rsi6: calcSingleRSI(closes, 6),
    rsi12: calcSingleRSI(closes, 12),
    rsi24: calcSingleRSI(closes, 24),
  };
}

/** 经典随机指标 KDJ(9, 3, 3)。 */
export function calcKDJ(bars: KlineBar[], period = 9): KdjResult {
  const k: Array<number | null> = [];
  const d: Array<number | null> = [];
  const j: Array<number | null> = [];
  let prevK = 50;
  let prevD = 50;

  for (let i = 0; i < bars.length; i += 1) {
    if (i + 1 < period) {
      k.push(null);
      d.push(null);
      j.push(null);
      continue;
    }
    let highest = -Infinity;
    let lowest = Infinity;
    for (let idx = i - period + 1; idx <= i; idx += 1) {
      if (bars[idx].high > highest) highest = bars[idx].high;
      if (bars[idx].low < lowest) lowest = bars[idx].low;
    }
    const rsv = highest > lowest ? ((bars[i].close - lowest) / (highest - lowest)) * 100 : 50;
    const currK = (2 / 3) * prevK + (1 / 3) * rsv;
    const currD = (2 / 3) * prevD + (1 / 3) * currK;
    const currJ = 3 * currK - 2 * currD;
    k.push(currK);
    d.push(currD);
    j.push(currJ);
    prevK = currK;
    prevD = currD;
  }
  return { k, d, j };
}

/** 将分钟级 IntradayBar 序列转换为通用 KlineBar 序列，供 15m/30m/60m 蜡烛与副图引擎直接复用。 */
export function intradayBarsToKlineBars(
  bars: IntradayBar[],
  prevCloseFallback: number,
): KlineBar[] {
  return bars.map((bar, idx) => {
    const prev =
      idx > 0 ? bars[idx - 1].close : prevCloseFallback > 0 ? prevCloseFallback : bar.open;
    const changePct = prev > 0 ? (bar.close - prev) / prev : 0;
    return {
      trade_date: bar.bar_time.slice(5, 16),
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      prev_close: prev,
      change_pct: changePct,
      volume: bar.volume,
      amount: bar.amount,
      turnover_rate: null,
    };
  });
}

/** 计算区间统计（测距）核心指标：涨跌幅、最大回撤、振幅、同坐标系均价与累计换手。 */
export function calcRangeMeasureStats(
  bars: KlineBar[],
  rawStartIdx: number,
  rawEndIdx: number,
  options?: { isAdjustedPrice?: boolean },
): RangeMeasureStats | null {
  if (bars.length === 0) return null;
  const startIdx = Math.max(0, Math.min(bars.length - 1, Math.min(rawStartIdx, rawEndIdx)));
  const endIdx = Math.max(0, Math.min(bars.length - 1, Math.max(rawStartIdx, rawEndIdx)));
  const slice = bars.slice(startIdx, endIdx + 1);
  if (slice.length === 0) return null;

  const isAdjustedPrice = Boolean(options?.isAdjustedPrice);
  const first = slice[0];
  const last = slice[slice.length - 1];
  const basePrice = first.prev_close > 0 ? first.prev_close : first.open;
  const endPrice = last.close;
  const changeAmount = endPrice - basePrice;
  const changePct = basePrice > 0 ? changeAmount / basePrice : 0;

  let highPrice = -Infinity;
  let lowPrice = Infinity;
  let peakClose = slice[0].close;
  let maxDrawdownPct = 0;
  let totalVolume = 0;
  let totalAmount = 0;
  let weightedTypicalSum = 0;
  let typicalSum = 0;
  let turnoverSum = 0;
  let hasTurnover = false;

  for (const b of slice) {
    if (b.high > highPrice) highPrice = b.high;
    if (b.low < lowPrice) lowPrice = b.low;
    if (b.close > peakClose) peakClose = b.close;
    if (peakClose > 0) {
      const dd = (b.close - peakClose) / peakClose;
      if (dd < maxDrawdownPct) maxDrawdownPct = dd;
    }
    const typical = (b.high + b.low + b.close) / 3;
    typicalSum += typical;
    if (b.volume > 0) {
      weightedTypicalSum += typical * b.volume;
    }
    totalVolume += b.volume;
    totalAmount += b.amount;
    if (
      b.turnover_rate !== null &&
      b.turnover_rate !== undefined &&
      Number.isFinite(b.turnover_rate)
    ) {
      turnoverSum += b.turnover_rate;
      hasTurnover = true;
    }
  }

  const amplitudePct = basePrice > 0 ? (highPrice - lowPrice) / basePrice : 0;
  const typicalVwap =
    totalVolume > 0 ? weightedTypicalSum / totalVolume : typicalSum / slice.length;
  const rawVwap = totalVolume > 0 && totalAmount > 0 ? totalAmount / totalVolume : null;
  // 前/后复权模式下未复权 amount/volume 会脱离复权坐标系，改用复权典型价成交量加权均价
  const vwap = isAdjustedPrice
    ? typicalVwap
    : rawVwap !== null && rawVwap >= lowPrice * 0.99 && rawVwap <= highPrice * 1.01
      ? rawVwap
      : typicalVwap;

  return {
    startIdx,
    endIdx,
    startDate: first.trade_date,
    endDate: last.trade_date,
    tradingBars: slice.length,
    startPrice: basePrice,
    endPrice,
    changeAmount,
    changePct,
    highPrice,
    lowPrice,
    amplitudePct,
    maxDrawdownPct,
    vwap,
    isAdjustedVwap: isAdjustedPrice,
    totalVolume,
    totalAmount,
    totalTurnoverPct: hasTurnover ? turnoverSum : null,
  };
}
