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
  buildIntradayTimelineLayout,
  findNearestBarIndexForSlot,
  type IntradayTimelineLayout,
} from "./intraday-schedule";
import {
  calcBOLL,
  calcKDJ,
  calcMA,
  calcMACD,
  calcRSI,
  intradayBarsToKlineBars,
} from "./technical-indicators";
import {
  type AdjustMode,
  CHART_GEOMETRY,
  type ChartAssetSeedInput,
  type ChartMode,
  getDefaultVisibleBarsForMode,
  isIntradayLineMode,
  isMinuteKlineMode,
  type KlineCursorInspection,
  type ScaleMode,
} from "./types";
import {
  computeKlineCursorInspection,
  computeViewportBounds,
  createPriceAxisMappers,
} from "./viewport-math";

interface UseChartViewportParams {
  seed: ChartAssetSeedInput;
  mode: ChartMode;
  adjust: AdjustMode;
  scaleMode: ScaleMode;
  decimals: number;
  isLiveApi?: boolean;
  externalKlineBars?: KlineBar[] | null;
  externalIntradayData?: { prevClose: number; bars: IntradayBar[] } | null;
  disablePan?: boolean;
}

/**
 * 封装主行情图表的横纵无级缩放、2D 左键平移、线性/对数坐标映射与全量技术指标切片。
 */
export function useChartViewport({
  seed,
  mode,
  adjust,
  scaleMode,
  decimals,
  isLiveApi = false,
  externalKlineBars,
  externalIntradayData,
  disablePan = false,
}: UseChartViewportParams) {
  const [visibleBars, setVisibleBars] = useState(65);
  const [yScale, setYScale] = useState(0.85);
  const [panOffsetBars, setPanOffsetBars] = useState(0);
  const [yPanRatio, setYPanRatio] = useState(0);
  const [isPanning, setIsPanning] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const [pointerPos, setPointerPos] = useState<{
    clientX: number;
    clientY: number;
  } | null>(null);
  const panCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      panCleanupRef.current?.();
      panCleanupRef.current = null;
    };
  }, []);

  const isIntraday = isIntradayLineMode(mode);
  const isMinuteKline = isMinuteKlineMode(mode);

  const intradayData = useMemo(() => {
    if (!isIntraday) return null;
    const raw = isLiveApi
      ? (externalIntradayData ?? null)
      : externalIntradayData && externalIntradayData.bars.length > 0
        ? externalIntradayData
        : generateDemoIntradayBars(seed, mode === "intraday_1d" ? "1D" : "5D");
    if (!raw || mode !== "intraday_1d" || raw.bars.length === 0) return raw;
    const lastDay = raw.bars[raw.bars.length - 1]?.bar_time.slice(0, 10) ?? "";
    if (lastDay.length === 10 && lastDay[4] === "-" && lastDay[7] === "-") {
      const sameDayBars = raw.bars.filter((b) => b.bar_time.slice(0, 10) === lastDay);
      if (sameDayBars.length > 0 && sameDayBars.length !== raw.bars.length) {
        return { ...raw, bars: sameDayBars };
      }
    }
    return raw;
  }, [externalIntradayData, isIntraday, isLiveApi, mode, seed]);

  const allKlineSeries = useMemo(() => {
    const empty = {
      bars: [] as KlineBar[],
      ma5: [] as Array<number | null>,
      ma10: [] as Array<number | null>,
      ma20: [] as Array<number | null>,
      ma60: [] as Array<number | null>,
      ma120: [] as Array<number | null>,
      ma250: [] as Array<number | null>,
      boll: {
        upper: [] as Array<number | null>,
        mid: [] as Array<number | null>,
        lower: [] as Array<number | null>,
      },
      volMa5: [] as Array<number | null>,
      volMa10: [] as Array<number | null>,
      macd: {
        dif: [] as Array<number | null>,
        dea: [] as Array<number | null>,
        hist: [] as Array<number | null>,
      },
      rsi: {
        rsi6: [] as Array<number | null>,
        rsi12: [] as Array<number | null>,
        rsi24: [] as Array<number | null>,
      },
      kdj: {
        k: [] as Array<number | null>,
        d: [] as Array<number | null>,
        j: [] as Array<number | null>,
      },
    };
    if (isIntraday) return empty;

    let bars: KlineBar[] = [];
    if (isMinuteKline) {
      const src = externalIntradayData ?? (isLiveApi ? null : generateDemoIntradayBars(seed, "1D"));
      bars = src ? intradayBarsToKlineBars(src.bars, src.prevClose) : [];
    } else if (isLiveApi) {
      bars = externalKlineBars ?? [];
    } else if (externalKlineBars !== undefined && externalKlineBars !== null) {
      bars = externalKlineBars;
    } else {
      const kMode = mode === "1W" || mode === "1M" ? mode : "1D";
      bars = resampleKlineBars(generateDemoDailyBars(seed, adjust), kMode);
    }

    const closes = bars.map((b) => b.close);
    const vols = bars.map((b) => b.volume);
    return {
      bars,
      ma5: calcMA(closes, 5),
      ma10: calcMA(closes, 10),
      ma20: calcMA(closes, 20),
      ma60: calcMA(closes, 60),
      ma120: calcMA(closes, 120),
      ma250: calcMA(closes, 250),
      boll: calcBOLL(closes, 20, 2),
      volMa5: calcMA(vols, 5),
      volMa10: calcMA(vols, 10),
      macd: calcMACD(closes),
      rsi: calcRSI(closes),
      kdj: calcKDJ(bars),
    };
  }, [
    adjust,
    externalIntradayData,
    externalKlineBars,
    isIntraday,
    isLiveApi,
    isMinuteKline,
    mode,
    seed,
  ]);

  const totalSeriesLen = isIntraday ? (intradayData?.bars.length ?? 0) : allKlineSeries.bars.length;
  const defaultBars = getDefaultVisibleBarsForMode(mode);
  const minVisibleBars = isIntraday ? 20 : 12;
  const maxVisibleBars = Math.max(
    minVisibleBars,
    isIntraday ? Math.max(totalSeriesLen, defaultBars) : 240,
  );
  const sliceCount = Math.max(minVisibleBars, Math.min(maxVisibleBars, Math.round(visibleBars)));
  const maxPanOffset = Math.max(0, totalSeriesLen - sliceCount);
  const effectivePanOffset = Math.max(0, Math.min(maxPanOffset, Math.round(panOffsetBars)));
  const windowEndIdx = totalSeriesLen - effectivePanOffset;
  const windowStartIdx = Math.max(0, windowEndIdx - sliceCount);

  const intradayBars = useMemo(
    () => (isIntraday && intradayData ? intradayData.bars.slice(windowStartIdx, windowEndIdx) : []),
    [intradayData, isIntraday, windowEndIdx, windowStartIdx],
  );
  const klineBars = isIntraday ? [] : allKlineSeries.bars.slice(windowStartIdx, windowEndIdx);
  const sliceArr = <T>(arr: T[]) => (isIntraday ? [] : arr.slice(windowStartIdx, windowEndIdx));

  const barsCount = isIntraday ? intradayBars.length : klineBars.length;
  const intradayTimeline = useMemo<IntradayTimelineLayout | null>(() => {
    if (
      !isIntraday ||
      intradayBars.length === 0 ||
      effectivePanOffset !== 0 ||
      sliceCount < totalSeriesLen
    ) {
      return null;
    }
    return buildIntradayTimelineLayout(
      mode === "intraday_1d" ? "intraday_1d" : "intraday_5d",
      intradayBars,
    );
  }, [effectivePanOffset, intradayBars, isIntraday, mode, sliceCount, totalSeriesLen]);
  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < barsCount
      ? hoverIdx
      : Math.max(0, barsCount - 1);

  const effectiveScaleMode: ScaleMode = isIntraday ? "linear" : scaleMode;
  const { minPrice, maxPrice, maxVol, baseFullSpan } = computeViewportBounds({
    isIntraday,
    intradayData,
    intradayBars,
    klineBars,
    yScale,
    yPanRatio,
    scaleMode: effectiveScaleMode,
  });

  const { svgW, padL, plotW, priceTop, priceBottom, priceH } = CHART_GEOMETRY;
  const priceSpan = Math.max(maxPrice - minPrice, 1e-6);
  const { priceToY, yToPrice, buildTicks } = createPriceAxisMappers(
    minPrice,
    maxPrice,
    effectiveScaleMode,
  );
  const slotToX = (slot: number, totalSlots: number) =>
    padL + (slot / Math.max(1, totalSlots - 1)) * plotW;
  const idxToX = (idx: number) => {
    if (intradayTimeline) {
      const clampedIdx = Math.max(0, Math.min(intradayTimeline.barSlots.length - 1, idx));
      const slot = intradayTimeline.barSlots[clampedIdx] ?? clampedIdx;
      return slotToX(slot, intradayTimeline.totalSlots);
    }
    return barsCount <= 1 ? padL + plotW / 2 : padL + ((idx + 0.5) / barsCount) * plotW;
  };

  const yTickCount = Math.max(5, Math.min(9, Math.round(5 + ((1 - yScale) / 0.75) * 4)));
  const yTicks = buildTicks(yTickCount, decimals);

  const xTickTarget = Math.max(4, Math.min(10, Math.round(3 + barsCount / 22)));
  const xTickIndices = useMemo(() => {
    if (barsCount <= 1) return barsCount === 1 ? [0] : [];
    const targetTicks = Math.min(barsCount, isIntraday ? Math.min(7, xTickTarget) : xTickTarget);
    const set = new Set<number>();
    for (let i = 0; i < targetTicks; i += 1) {
      set.add(targetTicks === 1 ? 0 : Math.round((i / (targetTicks - 1)) * (barsCount - 1)));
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
    return computeKlineCursorInspection({ activeKlineBar, hoverY, rawCursorPrice, priceToY });
  }, [activeKlineBar, hoverIdx, hoverY, isIntraday, priceToY, rawCursorPrice]);

  const getIndexFromClientX = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * svgW;
    const clampedX = Math.max(padL, Math.min(padL + plotW, relX));
    if (intradayTimeline) {
      const targetSlot = ((clampedX - padL) / plotW) * Math.max(1, intradayTimeline.totalSlots - 1);
      return findNearestBarIndexForSlot(intradayTimeline.barSlots, targetSlot);
    }
    return Math.min(
      barsCount - 1,
      Math.max(0, Math.floor(((clampedX - padL) / plotW) * barsCount)),
    );
  };

  const handleVerticalOnlyMove = (event: React.MouseEvent<SVGSVGElement>, currentSvgH: number) => {
    if (barsCount === 0 || isPanning) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const py = event.clientY - rect.top;
    const relY = (py / Math.max(1, rect.height)) * currentSvgH;
    setHoverY(Math.max(priceTop, Math.min(priceBottom, relY)));
  };

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>, currentSvgH: number) => {
    if (barsCount === 0 || isPanning) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const py = event.clientY - rect.top;
    const relY = (py / Math.max(1, rect.height)) * currentSvgH;
    setHoverIdx(getIndexFromClientX(event.clientX, rect));
    setHoverY(Math.max(priceTop, Math.min(priceBottom, relY)));
    setPointerPos({ clientX: event.clientX, clientY: event.clientY });
  };

  const handleSvgMouseDown = (
    event: React.MouseEvent<SVGSVGElement>,
    currentSvgH: number,
    onBarClick?: (barIdx: number, clientX: number, clientY: number) => void,
  ) => {
    if (disablePan || event.shiftKey || event.button !== 0 || barsCount === 0) return;
    event.preventDefault();
    const svgEl = event.currentTarget;
    const rect = svgEl.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startPanOffset = effectivePanOffset;
    const startYPanRatio = yPanRatio;
    const startPriceSpan = priceSpan;
    const startBaseFullSpan = Math.max(baseFullSpan, 1e-6);
    const effectiveSlotsForDrag = intradayTimeline ? intradayTimeline.totalSlots : barsCount;
    const barPixelW = Math.max(2, (rect.width * (plotW / svgW)) / effectiveSlotsForDrag);
    const plotPixelH = Math.max(20, rect.height * (priceH / currentSvgH));
    let didDrag = false;

    const handleWindowMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!didDrag && Math.hypot(dx, dy) > 5) {
        didDrag = true;
        setIsPanning(true);
        setHoverIdx(null);
        setHoverY(null);
        setPointerPos(null);
      }
      if (!didDrag) return;
      setPanOffsetBars(Math.max(0, Math.min(maxPanOffset, startPanOffset + dx / barPixelW)));
      setYPanRatio(
        Math.max(
          -1.2,
          Math.min(1.2, startYPanRatio + (dy / plotPixelH) * (startPriceSpan / startBaseFullSpan)),
        ),
      );
    };
    const stopPanning = (upEvent?: MouseEvent) => {
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("mouseup", stopPanning);
      panCleanupRef.current = null;
      if (didDrag) {
        setIsPanning(false);
      } else if (upEvent && onBarClick) {
        const clickedIdx = getIndexFromClientX(upEvent.clientX, rect);
        onBarClick(clickedIdx, upEvent.clientX, upEvent.clientY);
      }
    };

    panCleanupRef.current?.();
    panCleanupRef.current = () => {
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("mouseup", stopPanning);
      setIsPanning(false);
    };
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
    setVisibleBars(defaultBars);
    setYScale(0.85);
    setPanOffsetBars(0);
    setYPanRatio(0);
  };

  return {
    isIntraday,
    isMinuteKline,
    intradayData,
    intradayTimeline,
    allKlineBars: allKlineSeries.bars,
    intradayBars,
    klineBars,
    ma5: sliceArr(allKlineSeries.ma5),
    ma10: sliceArr(allKlineSeries.ma10),
    ma20: sliceArr(allKlineSeries.ma20),
    ma60: sliceArr(allKlineSeries.ma60),
    ma120: sliceArr(allKlineSeries.ma120),
    ma250: sliceArr(allKlineSeries.ma250),
    bollUpper: sliceArr(allKlineSeries.boll.upper),
    bollMid: sliceArr(allKlineSeries.boll.mid),
    bollLower: sliceArr(allKlineSeries.boll.lower),
    volMa5: sliceArr(allKlineSeries.volMa5),
    volMa10: sliceArr(allKlineSeries.volMa10),
    macd: {
      dif: sliceArr(allKlineSeries.macd.dif),
      dea: sliceArr(allKlineSeries.macd.dea),
      hist: sliceArr(allKlineSeries.macd.hist),
    },
    rsi: {
      rsi6: sliceArr(allKlineSeries.rsi.rsi6),
      rsi12: sliceArr(allKlineSeries.rsi.rsi12),
      rsi24: sliceArr(allKlineSeries.rsi.rsi24),
    },
    kdj: {
      k: sliceArr(allKlineSeries.kdj.k),
      d: sliceArr(allKlineSeries.kdj.d),
      j: sliceArr(allKlineSeries.kdj.j),
    },
    totalSeriesLen,
    minVisibleBars,
    maxVisibleBars,
    sliceCount,
    yScale,
    windowStartIdx,
    windowEndIdx,
    barsCount,
    activeIdx,
    minPrice,
    maxPrice,
    maxVol,
    yTicks,
    xTickIndices,
    activeIntradayBar,
    activeKlineBar,
    hoverIdx,
    rawCursorPrice,
    pointerPos,
    isPanning,
    klineCursorInspection,
    isViewModified:
      Math.abs(yScale - 0.85) > 0.01 ||
      sliceCount !== Math.min(maxVisibleBars, defaultBars) ||
      effectivePanOffset > 0 ||
      Math.abs(yPanRatio) > 0.005,
    priceToY,
    yToPrice,
    idxToX,
    getIndexFromClientX,
    setHoverIdx,
    setVisibleBars,
    setYScale,
    handleMouseMove,
    handleVerticalOnlyMove,
    handleSvgMouseDown,
    clearHover,
    resetForMode,
    resetPanOnly,
    resetViewport,
  };
}
