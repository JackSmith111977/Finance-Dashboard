import type { AssetSeed, IntradayBar, KlineBar } from "./types";

/** 确定性线性同余伪随机：杜绝 SSR Hydration Mismatch。 */
export function createSeededRandom(key: string): () => number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0 || 123456789;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function getDemoTradingDays(count: number): string[] {
  const days: string[] = [];
  let cursor = Date.UTC(2026, 11, 8);
  while (days.length < count) {
    const d = new Date(cursor);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(d.getUTCDate()).padStart(2, "0");
      days.push(`${yyyy}-${mm}-${dd}`);
    }
    cursor -= 86_400_000;
  }
  return days.reverse();
}

const DEMO_260_DAYS = getDemoTradingDays(260);

export function roundPrice(val: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/** 生成 260 根严格锚定最新行情快照的模拟日线序列（支持 qfq / hfq / none）。 */
export function generateDemoDailyBars(seed: AssetSeed, adjust: "qfq" | "hfq" | "none"): KlineBar[] {
  const rand = createSeededRandom(`${seed.asset.asset_id}:daily`);
  const targetClose = Number(seed.quote.close);
  const targetPrevClose = Number(seed.quote.prev_close);
  const targetOpen = Number(seed.quote.open);
  const targetHigh = Number(seed.quote.high);
  const targetLow = Number(seed.quote.low);
  const targetVol = Number(seed.quote.volume);
  const targetAmt = Number(seed.quote.amount);
  const decimals = seed.asset.asset_type === "ETF" ? 3 : 2;

  const ytdPct = Number(seed.baseMetrics.ret_ytd?.value ?? "0.08");
  const startFactor = 1 / (1 + ytdPct * 0.55);
  const n = DEMO_260_DAYS.length;

  // 先正向构造路径，再线性对齐到 targetPrevClose，最后一根完全锚定 quote
  const closes: number[] = [];
  let price = targetPrevClose * startFactor;
  const volScale = seed.asset.asset_type === "INDEX" ? 0.011 : 0.018;

  for (let i = 0; i < n - 1; i += 1) {
    const shock = (rand() - 0.485) * volScale * 2;
    price = Math.max(price * (1 + shock), 0.5);
    closes.push(price);
  }
  const penultimateRatio = targetPrevClose / closes[closes.length - 1];
  for (let i = 0; i < closes.length; i += 1) {
    const weight = i / Math.max(1, closes.length - 1);
    closes[i] =
      closes[i] *
      (startFactor * (1 - weight) + penultimateRatio * weight + (1 - startFactor) * (1 - weight));
  }
  closes[closes.length - 1] = targetPrevClose;

  // 模拟一个近期除权除息节点（落在默认 65 根日 K 视窗内），直观体现不复权向下跳空 vs 前/后复权连续形态
  const exDividendIdx = n - 32;
  const splitFactor = seed.asset.asset_type === "INDEX" ? 1 : 1.08;
  const isStock = seed.asset.asset_type === "STOCK";
  const baseTurnover =
    seed.quote.turnover_rate && Number(seed.quote.turnover_rate) > 0
      ? Number(seed.quote.turnover_rate)
      : 0.016;

  const bars: KlineBar[] = [];
  for (let i = 0; i < n; i += 1) {
    const isLast = i === n - 1;
    const adjScale =
      adjust === "qfq" ? 1 : adjust === "hfq" ? 1.82 : i < exDividendIdx ? splitFactor : 1;

    let open: number;
    let high: number;
    let low: number;
    let close: number;
    let prevClose: number;
    let volume: number;
    let amount: number;
    let turnoverRate: number | null = null;

    if (isLast) {
      open = roundPrice(targetOpen * adjScale, decimals);
      high = roundPrice(targetHigh * adjScale, decimals);
      low = roundPrice(targetLow * adjScale, decimals);
      close = roundPrice(targetClose * adjScale, decimals);
      prevClose = roundPrice(targetPrevClose * adjScale, decimals);
      volume = targetVol;
      amount = targetAmt;
      turnoverRate = isStock ? baseTurnover : null;
    } else {
      close = roundPrice(closes[i] * adjScale, decimals);
      prevClose =
        i === 0 ? roundPrice(close / (1 + (rand() - 0.5) * 0.02), decimals) : bars[i - 1].close;
      const gap = (rand() - 0.5) * 0.008;
      // 不复权在除权日模拟开盘参考价同步除权，避免单根变成虚假大阴线而是真实向下跳空缺口
      const refOpenBase = i === 0 ? prevClose : roundPrice(closes[i - 1] * adjScale, decimals);
      open = roundPrice(refOpenBase * (1 + gap), decimals);
      const bodyMax = Math.max(open, close);
      const bodyMin = Math.min(open, close);
      high = roundPrice(bodyMax * (1 + rand() * 0.012), decimals);
      low = roundPrice(bodyMin * (1 - rand() * 0.012), decimals);
      const volMult = 0.65 + rand() * 0.85;
      volume = Math.round(targetVol * volMult);
      amount = Math.round(targetAmt * volMult);
      turnoverRate = isStock ? Number((baseTurnover * volMult).toFixed(4)) : null;
    }

    const changePct = prevClose > 0 ? (close - prevClose) / prevClose : 0;
    bars.push({
      trade_date: DEMO_260_DAYS[i],
      open,
      high,
      low,
      close,
      prev_close: prevClose,
      change_pct: changePct,
      volume,
      amount,
      turnover_rate: turnoverRate,
    });
  }
  return bars;
}

/** 对齐 calculations.md：先复权再按 ISO 周 / 自然月聚合。 */
export function resampleKlineBars(dailyBars: KlineBar[], period: "1D" | "1W" | "1M"): KlineBar[] {
  if (period === "1D") return dailyBars;
  const buckets = new Map<string, KlineBar[]>();
  for (const bar of dailyBars) {
    let key: string;
    if (period === "1M") {
      key = bar.trade_date.slice(0, 7);
    } else {
      const [y, m, d] = bar.trade_date.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      const dayNum = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
      key = `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
    }
    const group = buckets.get(key);
    if (group) group.push(bar);
    else buckets.set(key, [bar]);
  }

  const resampled: KlineBar[] = [];
  for (const group of buckets.values()) {
    const first = group[0];
    const last = group[group.length - 1];
    const prevClose =
      resampled.length > 0 ? resampled[resampled.length - 1].close : first.prev_close;
    const high = Math.max(...group.map((g) => g.high));
    const low = Math.min(...group.map((g) => g.low));
    const volume = group.reduce((acc, g) => acc + g.volume, 0);
    const amount = group.reduce((acc, g) => acc + g.amount, 0);
    resampled.push({
      trade_date: last.trade_date,
      open: first.open,
      high,
      low,
      close: last.close,
      prev_close: prevClose,
      change_pct: prevClose > 0 ? (last.close - prevClose) / prevClose : 0,
      volume,
      amount,
    });
  }
  return resampled;
}

/** 生成 1D / 5D 确定性分时序列（含精确累计 amount/volume 推导的 VWAP 黄线）。 */
export function generateDemoIntradayBars(
  seed: AssetSeed,
  range: "1D" | "5D",
): { prevClose: number; bars: IntradayBar[] } {
  const rand = createSeededRandom(`${seed.asset.asset_id}:intraday:${range}`);
  const isIndex = seed.asset.asset_type === "INDEX";
  const decimals = seed.asset.asset_type === "ETF" ? 3 : 2;
  const targetClose = Number(seed.quote.close);
  const prevClose = Number(seed.quote.prev_close);
  const targetOpen = Number(seed.quote.open);
  const dailyVol = Number(seed.quote.volume);

  const dates =
    range === "1D" ? [DEMO_260_DAYS[DEMO_260_DAYS.length - 1]] : DEMO_260_DAYS.slice(-5);
  const bars: IntradayBar[] = [];
  // 1D 每 2 分钟采 121 点；5D 每天采 48 点（共 240 点），足够在 SVG 上丝滑渲染
  const slotsPerDay = range === "1D" ? 121 : 48;

  for (let dIdx = 0; dIdx < dates.length; dIdx += 1) {
    const dayStr = dates[dIdx];
    const isLastDay = dIdx === dates.length - 1;
    let cumVol = 0;
    let cumAmt = 0;
    const dayStartPrice = isLastDay
      ? targetOpen
      : roundPrice(prevClose * (0.985 + rand() * 0.03), decimals);
    const dayEndPrice = isLastDay
      ? targetClose
      : roundPrice(prevClose * (0.99 + rand() * 0.02), decimals);

    let p = dayStartPrice;
    const rawPrices: number[] = [];
    for (let s = 0; s < slotsPerDay; s += 1) {
      if (s === 0) {
        rawPrices.push(dayStartPrice);
      } else {
        p = p * (1 + (rand() - 0.5) * 0.0038);
        rawPrices.push(p);
      }
    }
    const endFix = dayEndPrice - rawPrices[rawPrices.length - 1];

    for (let s = 0; s < slotsPerDay; s += 1) {
      const progress = s / Math.max(1, slotsPerDay - 1);
      const minutesFromOpen = Math.round(progress * 240);
      const totalMin =
        minutesFromOpen <= 120 ? 9 * 60 + 30 + minutesFromOpen : 13 * 60 + (minutesFromOpen - 120);
      const hh = String(Math.floor(totalMin / 60)).padStart(2, "0");
      const mm = String(totalMin % 60).padStart(2, "0");

      const barClose = roundPrice(rawPrices[s] + endFix * progress, decimals);
      const uShape = 1.6 - Math.sin(progress * Math.PI) * 0.95;
      const slotVol = Math.max(
        100,
        Math.round((dailyVol / slotsPerDay) * uShape * (0.7 + rand() * 0.6)),
      );
      const slotAmt = slotVol * barClose;
      cumVol += slotVol;
      cumAmt += slotAmt;

      bars.push({
        bar_time: `${dayStr} ${hh}:${mm}`,
        open: s === 0 ? dayStartPrice : bars[bars.length - 1].close,
        high: roundPrice(barClose * 1.001, decimals),
        low: roundPrice(barClose * 0.999, decimals),
        close: barClose,
        volume: slotVol,
        amount: slotAmt,
        avg_price: isIndex ? null : roundPrice(cumAmt / Math.max(1, cumVol), decimals),
      });
    }
  }

  return { prevClose, bars };
}
