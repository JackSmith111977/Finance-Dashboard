import { DEMO_FRESHNESS_EOD } from "./catalog";
import { createSeededRandom, generateDemoIntradayBars, roundPrice } from "./kline-generators";
import { DEMO_ASSET_SEEDS } from "./seeds";
import type { AssetSeed, MarketOverviewData, ValuationPoint } from "./types";

/** 生成 2018-01 至 2026-12 月度历史估值序列（对齐 data-sync.md 2018 起始真实边界）。 */
export function generateDemoValuationHistory(
  seed: AssetSeed,
  windowType: "3Y" | "5Y" | "10Y" | "ALL",
): ValuationPoint[] {
  if (!seed.peBaseRange || !seed.pbBaseRange) return [];
  const rand = createSeededRandom(`${seed.asset.asset_id}:valuation`);
  const [peMin, peMax] = seed.peBaseRange;
  const [pbMin, pbMax] = seed.pbBaseRange;
  const targetPe = Number(seed.quote.pe_ttm ?? (peMin + peMax) / 2);
  const targetPb = Number(seed.quote.pb ?? (pbMin + pbMax) / 2);

  // 2018-01 至 2026-12 共 108 个月（2018-01 反映 stock_value_em 真实边界）
  const points: ValuationPoint[] = [];
  let peVal = (peMin + peMax) * 0.52;
  let pbVal = (pbMin + pbMax) * 0.52;

  for (let i = 0; i < 108; i += 1) {
    const year = 2018 + Math.floor(i / 12);
    const month = (i % 12) + 1;
    const ym = `${year}-${String(month).padStart(2, "0")}-25`;
    const isLast = i === 107;
    if (isLast) {
      points.push({ trade_date: "2026-12-08", pe_ttm: targetPe, pb: targetPb });
    } else {
      const wave = Math.sin(i * 0.24) * 0.08 + (rand() - 0.5) * 0.14;
      peVal = Math.min(peMax, Math.max(peMin, peVal * (1 + wave)));
      pbVal = Math.min(pbMax, Math.max(pbMin, pbVal * (1 + wave * 0.85)));
      points.push({
        trade_date: ym,
        pe_ttm: roundPrice(peVal, 2),
        pb: roundPrice(pbVal, 2),
      });
    }
  }

  const sliceMonths = windowType === "3Y" ? 36 : windowType === "5Y" ? 60 : points.length;
  return points.slice(-sliceMonths);
}

/** 提取单只标的当日 32 点分时缩略图序列（供自选表与大盘卡使用）。 */
export function getAssetIntradaySparkline(seed: AssetSeed): number[] {
  const { bars } = generateDemoIntradayBars(seed, "1D");
  const step = Math.max(1, Math.floor(bars.length / 32));
  return bars.filter((_, idx) => idx % step === 0 || idx === bars.length - 1).map((b) => b.close);
}

/** 构造大盘概览数据（含全部 9 只可选核心指数 + 两市总成交额 + 涨跌宽度条）。 */
export function getDemoMarketOverview(): MarketOverviewData {
  const indexSeeds = DEMO_ASSET_SEEDS.filter((s) => s.isIndexOverview);
  const indices = indexSeeds.map((seed) => ({
    asset: seed.asset,
    quote: seed.quote,
    sparkline: getAssetIntradaySparkline(seed),
  }));

  const shAmount = Number(indices[0]?.quote.amount ?? "0");
  const szAmount = Number(indices[1]?.quote.amount ?? "0");
  const totalAmount = shAmount + szAmount;
  const prevTotalAmount = Math.round(totalAmount * 0.932);
  const amountDelta = totalAmount - prevTotalAmount;
  const amountDeltaPct = prevTotalAmount > 0 ? amountDelta / prevTotalAmount : 0;

  return {
    freshness: DEMO_FRESHNESS_EOD,
    total_amount: String(totalAmount),
    prev_total_amount: String(prevTotalAmount),
    amount_delta: String(amountDelta),
    amount_delta_pct: amountDeltaPct.toFixed(4),
    breadth: {
      up_count: 3420,
      flat_count: 245,
      down_count: 1918,
      limit_up_count: 68,
      limit_down_count: 11,
      activity_pct: "0.6420",
    },
    indices,
  };
}
