import type { IntradayBar, KlineBar } from "../../mock-data";
import { CHART_GEOMETRY, type KlineCursorInspection, type ScaleMode } from "./types";

const LOG_MIN_EPS = 1e-4;

/**
 * 构建线性 / 对数坐标的价格到 SVG Y 坐标映射函数。
 */
export function createPriceAxisMappers(
  minPrice: number,
  maxPrice: number,
  scaleMode: ScaleMode,
): {
  priceToY: (p: number) => number;
  yToPrice: (y: number) => number;
  buildTicks: (count: number, decimals: number) => Array<{ y: number; label: string }>;
} {
  const { priceTop, priceH } = CHART_GEOMETRY;

  if (scaleMode === "log" && maxPrice > LOG_MIN_EPS) {
    const safeMin = Math.max(minPrice, LOG_MIN_EPS);
    const safeMax = Math.max(maxPrice, safeMin * 1.001);
    const logMin = Math.log(safeMin);
    const logMax = Math.log(safeMax);
    const logSpan = Math.max(logMax - logMin, 1e-6);

    const priceToY = (p: number) => {
      const lp = Math.log(Math.max(p, LOG_MIN_EPS));
      return priceTop + (1 - (lp - logMin) / logSpan) * priceH;
    };
    const yToPrice = (y: number) => {
      const ratio = 1 - (y - priceTop) / priceH;
      return Math.exp(logMin + ratio * logSpan);
    };
    const buildTicks = (count: number, decimals: number) =>
      Array.from({ length: count }, (_, idx) => {
        const t = count <= 1 ? 0.5 : idx / (count - 1);
        const val = Math.exp(logMax - t * logSpan);
        return { y: priceTop + t * priceH, label: val.toFixed(decimals) };
      });

    return { priceToY, yToPrice, buildTicks };
  }

  const priceSpan = Math.max(maxPrice - minPrice, 1e-6);
  const priceToY = (p: number) => priceTop + (1 - (p - minPrice) / priceSpan) * priceH;
  const yToPrice = (y: number) => maxPrice - ((y - priceTop) / priceH) * priceSpan;
  const buildTicks = (count: number, decimals: number) =>
    Array.from({ length: count }, (_, idx) => {
      const t = count <= 1 ? 0.5 : idx / (count - 1);
      const val = maxPrice - t * priceSpan;
      return { y: priceTop + t * priceH, label: val.toFixed(decimals) };
    });

  return { priceToY, yToPrice, buildTicks };
}

/**
 * 计算当前可见窗口内的价格上下边界、最大成交量与纵轴缩放基准跨度。
 */
export function computeViewportBounds(params: {
  isIntraday: boolean;
  intradayData: { prevClose: number; bars: IntradayBar[] } | null;
  intradayBars: IntradayBar[];
  klineBars: KlineBar[];
  yScale: number;
  yPanRatio: number;
  scaleMode?: ScaleMode;
}): { minPrice: number; maxPrice: number; maxVol: number; baseFullSpan: number } {
  const {
    isIntraday,
    intradayData,
    intradayBars,
    klineBars,
    yScale,
    yPanRatio,
    scaleMode = "linear",
  } = params;
  let minPrice = 0;
  let maxPrice = 1;
  let maxVol = 1;
  let baseFullSpan = 1;

  if (isIntraday && intradayData && intradayBars.length > 0) {
    const prices: number[] = [intradayData.prevClose];
    for (const b of intradayBars) {
      prices.push(b.close);
      if (b.avg_price !== null) prices.push(b.avg_price);
      if (b.volume > maxVol) maxVol = b.volume;
    }
    const rawMin = Math.min(...prices);
    const rawMax = Math.max(...prices);
    const mid = (rawMin + rawMax) / 2;
    const baseHalfSpan = Math.max(((rawMax - rawMin) / 2) * 1.12, rawMax * 0.004);
    baseFullSpan = baseHalfSpan * 2;
    const halfSpan = baseHalfSpan / yScale;
    const priceShift = yPanRatio * baseFullSpan;
    minPrice = mid - halfSpan + priceShift;
    maxPrice = mid + halfSpan + priceShift;
  } else if (!isIntraday && klineBars.length > 0) {
    const prices: number[] = [];
    klineBars.forEach((b) => {
      prices.push(b.low, b.high);
      if (b.volume > maxVol) maxVol = b.volume;
    });
    const rawMin = Math.min(...prices);
    const rawMax = Math.max(...prices);
    const mid = (rawMin + rawMax) / 2;
    const baseHalfSpan = Math.max(((rawMax - rawMin) / 2) * 1.12, rawMax * 0.01);
    baseFullSpan = baseHalfSpan * 2;
    const halfSpan = baseHalfSpan / yScale;
    const priceShift = yPanRatio * baseFullSpan;
    minPrice = mid - halfSpan + priceShift;
    maxPrice = mid + halfSpan + priceShift;

    if (scaleMode === "log") {
      const positiveFloor = Math.max(rawMin * 0.5, LOG_MIN_EPS);
      if (minPrice < positiveFloor) {
        minPrice = positiveFloor;
      }
      if (maxPrice <= minPrice * 1.01) {
        maxPrice = minPrice * 1.05;
      }
    }
  }

  return { minPrice, maxPrice, maxVol, baseFullSpan };
}

/**
 * 计算鼠标悬停在单根 K 线时的上下界严格夹紧价格、准星坐标与相对位置指标。
 */
export function computeKlineCursorInspection(params: {
  activeKlineBar: KlineBar;
  hoverY: number;
  rawCursorPrice: number;
  priceToY: (p: number) => number;
}): KlineCursorInspection {
  const { activeKlineBar, hoverY, rawCursorPrice, priceToY } = params;
  const { priceTop, priceBottom } = CHART_GEOMETRY;
  const yHigh = priceToY(activeKlineBar.high);
  const yLow = priceToY(activeKlineBar.low);
  const yOpen = priceToY(activeKlineBar.open);
  const yClose = priceToY(activeKlineBar.close);

  let clampedPrice: number;
  let clampedSvgY: number;
  let statusLabel: string;
  let boundState: "UPPER" | "LOWER" | "INSIDE";

  if (hoverY <= yHigh) {
    clampedPrice = activeKlineBar.high;
    clampedSvgY = yHigh;
    boundState = "UPPER";
    statusLabel = "上界(最高)";
  } else if (hoverY >= yLow) {
    clampedPrice = activeKlineBar.low;
    clampedSvgY = yLow;
    boundState = "LOWER";
    statusLabel = "下界(最低)";
  } else {
    clampedPrice = Math.max(activeKlineBar.low, Math.min(activeKlineBar.high, rawCursorPrice));
    clampedSvgY = hoverY;
    boundState = "INSIDE";
    if (Math.abs(hoverY - yOpen) <= 2.5) statusLabel = "≈ 开盘价";
    else if (Math.abs(hoverY - yClose) <= 2.5) statusLabel = "≈ 收盘价";
    else statusLabel = "柱内定位";
  }

  const barRange = activeKlineBar.high - activeKlineBar.low;
  const clampedPosPct =
    barRange > 1e-8
      ? boundState === "UPPER"
        ? 100
        : boundState === "LOWER"
          ? 0
          : Math.max(0, Math.min(100, ((clampedPrice - activeKlineBar.low) / barRange) * 100))
      : 100;

  return {
    yHigh: Math.max(priceTop, Math.min(priceBottom, yHigh)),
    yLow: Math.max(priceTop, Math.min(priceBottom, yLow)),
    visualCrosshairY: Math.max(priceTop, Math.min(priceBottom, clampedSvgY)),
    boundState,
    statusLabel,
    clampedPosPct,
    distFromLow: Math.max(0, clampedPrice - activeKlineBar.low),
    distToHigh: Math.max(0, activeKlineBar.high - clampedPrice),
    vsPrevClosePct:
      activeKlineBar.prev_close > 0
        ? (clampedPrice - activeKlineBar.prev_close) / activeKlineBar.prev_close
        : 0,
    vsOpenPct:
      activeKlineBar.open > 0 ? (clampedPrice - activeKlineBar.open) / activeKlineBar.open : 0,
    amplitudePct: activeKlineBar.prev_close > 0 ? barRange / activeKlineBar.prev_close : 0,
    clampedPrice,
  };
}
