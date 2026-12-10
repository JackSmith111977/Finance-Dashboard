"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  generateDemoDailyBars,
  generateDemoIntradayBars,
  type IntradayBar,
  type KlineBar,
  resampleKlineBars,
} from "../../mock-data";
import {
  type AdjustMode,
  calcMA,
  CHART_GEOMETRY,
  type ChartAssetSeedInput,
  type ChartMode,
  getDefaultVisibleBarsForMode,
  type KlineCursorInspection,
} from "./types";
import { computeKlineCursorInspection, computeViewportBounds } from "./viewport-math";

interface UseChartViewportParams {
  seed: ChartAssetSeedInput;
  mode: ChartMode;
  adjust: AdjustMode;
  decimals: number;
  isLiveApi?: boolean;
  externalKlineBars?: KlineBar[] | null;
  externalIntradayData?: { prevClose: number; bars: IntradayBar[] } | null;
}

/**
 * 封装主行情图表的横纵无级缩放、2D 左键平移、坐标映射及 K 线单柱上下界严格夹紧反算。
 */
export function useChartViewport({
  seed,
  mode,
  adjust,
  decimals,
  isLiveApi = false,
  externalKlineBars,
  externalIntradayData,
}: UseChartViewportParams) {
  const [visibleBars, setVisibleBars] = useState(65);
  const [yScale, setYScale] = useState(0.85);
  const [panOffsetBars, setPanOffsetBars] = useState(0);
  const [yPanRatio, setYPanRatio] = useState(0);
  const [isPanning, setIsPanning] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const [pointerPos, setPointerPos] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const panCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      panCleanupRef.current?.();
      panCleanupRef.current = null;
    };
  }, []);

  const isIntraday = mode === "intraday_1d" || mode === "intraday_5d";

  const intradayData = useMemo(() => {
    if (!isIntraday) return null;
    if (isLiveApi) {
      return externalIntradayData ?? null;
    }
    if (externalIntradayData && externalIntradayData.bars.length > 0) {
      return externalIntradayData;
    }
    return generateDemoIntradayBars(seed, mode === "intraday_1d" ? "1D" : "5D");
  }, [externalIntradayData, isIntraday, isLiveApi, mode, seed]);

  const allKlineSeries = useMemo(() => {
    if (isIntraday) {
      return {
        bars: [],
        ma5: [] as Array<number | null>,
        ma20: [] as Array<number | null>,
        ma60: [] as Array<number | null>,
      };
    }
    const bars = isLiveApi
      ? (externalKlineBars ?? [])
      : externalKlineBars !== undefined && externalKlineBars !== null
        ? externalKlineBars
        : resampleKlineBars(generateDemoDailyBars(seed, adjust), mode);
    const closes = bars.map((b) => b.close);
    return {
      bars,
      ma5: calcMA(closes, 5),
      ma20: calcMA(closes, 20),
      ma60: calcMA(closes, 60),
    };
  }, [adjust, externalKlineBars, isIntraday, isLiveApi, mode, seed]);

  const totalSeriesLen = isIntraday ? (intradayData?.bars.length ?? 0) : allKlineSeries.bars.length;
  const defaultBars = getDefaultVisibleBarsForMode(mode);
  const minVisibleBars = isIntraday ? 20 : 12;
  const maxVisibleBars = Math.max(minVisibleBars, isIntraday ? totalSeriesLen : 240);
  const sliceCount = Math.max(minVisibleBars, Math.min(maxVisibleBars, Math.round(visibleBars)));
  const maxPanOffset = Math.max(0, totalSeriesLen - sliceCount);
  const effectivePanOffset = Math.max(0, Math.min(maxPanOffset, Math.round(panOffsetBars)));
  const windowEndIdx = totalSeriesLen - effectivePanOffset;
  const windowStartIdx = Math.max(0, windowEndIdx - sliceCount);

  const intradayBars =
    isIntraday && intradayData ? intradayData.bars.slice(windowStartIdx, windowEndIdx) : [];
  const klineBars = isIntraday ? [] : allKlineSeries.bars.slice(windowStartIdx, windowEndIdx);
  const ma5 = isIntraday ? [] : allKlineSeries.ma5.slice(windowStartIdx, windowEndIdx);
  const ma20 = isIntraday ? [] : allKlineSeries.ma20.slice(windowStartIdx, windowEndIdx);
  const ma60 = isIntraday ? [] : allKlineSeries.ma60.slice(windowStartIdx, windowEndIdx);

  const barsCount = isIntraday ? intradayBars.length : klineBars.length;
  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < barsCount
      ? hoverIdx
      : Math.max(0, barsCount - 1);

  const { minPrice, maxPrice, maxVol, baseFullSpan } = computeViewportBounds({
    isIntraday,
    intradayData,
    intradayBars,
    klineBars,
    yScale,
    yPanRatio,
  });

  const { svgW, svgH, padL, plotW, priceTop, priceBottom, priceH } = CHART_GEOMETRY;
  const priceSpan = Math.max(maxPrice - minPrice, 1e-6);
  const priceToY = (p: number) => priceTop + (1 - (p - minPrice) / priceSpan) * priceH;
  const yToPrice = (y: number) => maxPrice - ((y - priceTop) / priceH) * priceSpan;
  const idxToX = (idx: number) =>
    barsCount <= 1 ? padL + plotW / 2 : padL + ((idx + 0.5) / barsCount) * plotW;

  const yTickCount = Math.max(5, Math.min(9, Math.round(5 + ((1 - yScale) / 0.75) * 4)));
  const yTicks = Array.from({ length: yTickCount }, (_, idx) => {
    const t = yTickCount <= 1 ? 0.5 : idx / (yTickCount - 1);
    const val = maxPrice - t * priceSpan;
    return { y: priceTop + t * priceH, label: val.toFixed(decimals) };
  });

  const xTickTarget = Math.max(4, Math.min(10, Math.round(3 + barsCount / 22)));
  const xTickIndices = useMemo(() => {
    if (barsCount <= 1) return barsCount === 1 ? [0] : [];
    const targetTicks = Math.min(barsCount, isIntraday ? Math.min(7, xTickTarget) : xTickTarget);
    const set = new Set<number>();
    for (let i = 0; i < targetTicks; i += 1) {
      const idx = targetTicks === 1 ? 0 : Math.round((i / (targetTicks - 1)) * (barsCount - 1));
      set.add(idx);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [barsCount, isIntraday, xTickTarget]);

  const activeIntradayBar = isIntraday ? intradayBars[activeIdx] : undefined;
  const activeKlineBar = !isIntraday ? klineBars[activeIdx] : undefined;
  const rawCursorPrice = hoverY !== null ? yToPrice(hoverY) : null;

  const klineCursorInspection = useMemo<KlineCursorInspection | null>(() => {
    if (
      isIntraday ||
      !activeKlineBar ||
      hoverIdx === null ||
      hoverY === null ||
      rawCursorPrice === null
    ) {
      return null;
    }
    return computeKlineCursorInspection({
      activeKlineBar,
      hoverY,
      rawCursorPrice,
      minPrice,
      priceSpan,
    });
  }, [activeKlineBar, hoverIdx, hoverY, isIntraday, minPrice, priceSpan, rawCursorPrice]);

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (barsCount === 0 || isPanning) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const relX = (px / rect.width) * svgW;
    const relY = (py / rect.height) * svgH;
    const clampedX = Math.max(padL, Math.min(padL + plotW, relX));
    const ratio = (clampedX - padL) / plotW;
    setHoverIdx(Math.min(barsCount - 1, Math.max(0, Math.floor(ratio * barsCount))));
    setHoverY(Math.max(priceTop, Math.min(priceBottom, relY)));
    setPointerPos({ x: px, y: py, width: rect.width, height: rect.height });
  };

  const handleSvgMouseDown = (event: React.MouseEvent<SVGSVGElement>) => {
    if (event.button !== 0 || barsCount === 0) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startPanOffset = effectivePanOffset;
    const startYPanRatio = yPanRatio;
    const startPriceSpan = priceSpan;
    const startBaseFullSpan = Math.max(baseFullSpan, 1e-6);
    const barPixelW = Math.max(2, (rect.width * (plotW / svgW)) / barsCount);
    const plotPixelH = Math.max(20, rect.height * (priceH / svgH));

    setIsPanning(true);
    setHoverIdx(null);
    setHoverY(null);
    setPointerPos(null);

    const handleWindowMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      setPanOffsetBars(Math.max(0, Math.min(maxPanOffset, startPanOffset + dx / barPixelW)));
      setYPanRatio(
        Math.max(
          -1.2,
          Math.min(1.2, startYPanRatio + (dy / plotPixelH) * (startPriceSpan / startBaseFullSpan)),
        ),
      );
    };

    const stopPanning = () => {
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("mouseup", stopPanning);
      panCleanupRef.current = null;
      setIsPanning(false);
    };

    panCleanupRef.current?.();
    panCleanupRef.current = stopPanning;
    window.addEventListener("mousemove", handleWindowMouseMove);
    window.addEventListener("mouseup", stopPanning);
  };

  const clearHover = () => {
    setHoverIdx(null);
    setHoverY(null);
    setPointerPos(null);
  };

  const resetForMode = (nextMode: ChartMode) => {
    setVisibleBars(getDefaultVisibleBarsForMode(nextMode));
    setYScale(0.85);
    setPanOffsetBars(0);
    setYPanRatio(0);
    clearHover();
  };

  const resetPanOnly = () => {
    setPanOffsetBars(0);
    setYPanRatio(0);
  };

  const resetViewport = () => {
    setPanOffsetBars(0);
    setYPanRatio(0);
    setYScale(0.85);
    setVisibleBars(defaultBars);
  };

  const isViewModified =
    effectivePanOffset !== 0 ||
    Math.abs(yPanRatio) > 0.005 ||
    Math.abs(yScale - 0.85) > 0.01 ||
    Math.round(visibleBars) !== defaultBars;

  return {
    isIntraday,
    intradayData,
    intradayBars,
    klineBars,
    ma5,
    ma20,
    ma60,
    barsCount,
    defaultBars,
    minVisibleBars,
    maxVisibleBars,
    visibleBars,
    yScale,
    windowStartIdx,
    activeIdx,
    activeIntradayBar,
    activeKlineBar,
    minPrice,
    maxPrice,
    maxVol,
    yTicks,
    xTickIndices,
    hoverIdx,
    pointerPos,
    rawCursorPrice,
    isPanning,
    isViewModified,
    klineCursorInspection,
    priceToY,
    idxToX,
    setVisibleBars,
    setYScale,
    clearHover,
    handleMouseMove,
    handleSvgMouseDown,
    resetForMode,
    resetPanOnly,
    resetViewport,
  };
}
