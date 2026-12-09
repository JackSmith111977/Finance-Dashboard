import type { IntradayBar, KlineBar } from "../../mock-data";
import { CHART_GEOMETRY, type KlineCursorInspection } from "./types";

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
}): { minPrice: number; maxPrice: number; maxVol: number; baseFullSpan: number } {
  const { isIntraday, intradayData, intradayBars, klineBars, yScale, yPanRatio } = params;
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
  minPrice: number;
  priceSpan: number;
}): KlineCursorInspection {
  const { activeKlineBar, hoverY, rawCursorPrice, minPrice, priceSpan } = params;
  const { priceTop, priceBottom, priceH } = CHART_GEOMETRY;
  const toY = (p: number) => priceTop + (1 - (p - minPrice) / priceSpan) * priceH;
  const yHigh = toY(activeKlineBar.high);
  const yLow = toY(activeKlineBar.low);
  const yOpen = toY(activeKlineBar.open);
  const yClose = toY(activeKlineBar.close);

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
