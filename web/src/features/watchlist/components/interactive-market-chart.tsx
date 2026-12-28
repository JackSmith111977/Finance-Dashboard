"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  LoadingSpinnerRing,
  SyncStatusPill,
  TopLoadingBar,
} from "@/components/ui/loading-feedback";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import { adaptIntradayResponse, adaptKlineBars } from "../api/adapters";
import { useAssetIntradayQuery, useAssetKlineQuery, useBackendAvailability } from "../api/hooks";
import type { PriceLevelItem, RealtimeSnapshot, TradeRecord } from "../mock-data";
import { AxisDensityWheel } from "./market-chart/axis-density-wheel";
import { ChartCompareHud } from "./market-chart/chart-compare-hud";
import { ChartComparePopover, type CompareTargetSpec } from "./market-chart/chart-compare-popover";
import { ChartFloatingStack, type ViewportAnchor } from "./market-chart/chart-floating-stack";
import { ChartHudReadout } from "./market-chart/chart-hud-readout";
import { type TechnicalLineLegendItem } from "./market-chart/chart-indicator-legend";
import { ChartRightSidebar } from "./market-chart/chart-right-sidebar";
import { ChartSubpaneCanvas } from "./market-chart/chart-subpane-canvas";
import { ChartSvgCanvas } from "./market-chart/chart-svg-canvas";
import { ChartToolbar } from "./market-chart/chart-toolbar";
import { calcCyqDistribution } from "./market-chart/cyq-calculator";
import {
  type CursorSubpaneSnapshot,
  KlineCursorTooltip,
} from "./market-chart/kline-cursor-tooltip";
import { PriceLevelInlineForm } from "./market-chart/price-level-inline-form";
import { RangeMeasureCard } from "./market-chart/range-measure-card";
import { calcRangeMeasureStats } from "./market-chart/technical-indicators";
import { type CandleTradeGroup, mapTradesToVisibleBars } from "./market-chart/trade-markers";
import { TradeMarkerPopover } from "./market-chart/trade-marker-popover";
import {
  type AdjustMode,
  CHART_GEOMETRY,
  type ChartAssetSeedInput,
  type ChartMode,
  getMinutePeriodFromMode,
  isIntradayLineMode,
  isMinuteKlineMode,
  type ScaleMode,
  type SubpaneIndicator,
} from "./market-chart/types";
import { useChartCompareData } from "./market-chart/use-chart-compare-data";
import { useChartViewport } from "./market-chart/use-chart-viewport";

export type { AdjustMode, ChartAssetSeedInput, ChartMode };

interface InteractiveMarketChartProps {
  seed: ChartAssetSeedInput;
  realtimeSnapshot?: RealtimeSnapshot | null;
  targetBuyPrice: string | null;
  targetSellPrice: string | null;
  priceLevels?: PriceLevelItem[];
  trades?: TradeRecord[];
  pollInterval?: number | false;
  isParentSyncing?: boolean;
  onUpdatePriceLevels?: (next: PriceLevelItem[]) => void;
  onQuickAddTrade?: (presetDate: string, presetPrice: string) => void;
  onEditTrade?: (record: TradeRecord) => void;
  onDeleteTrade?: (tradeId: string) => void;
}

/**
 * 标的行情主交互图表编排壳（分时/分钟K/日周月K + 双副图 + 对数坐标 + 区间统计 + 对比叠加 + 统一浮卡容器）。
 */
export function InteractiveMarketChart({
  seed,
  realtimeSnapshot,
  targetBuyPrice,
  targetSellPrice,
  priceLevels = [],
  trades = [],
  pollInterval = false,
  isParentSyncing = false,
  onUpdatePriceLevels,
  onQuickAddTrade,
  onEditTrade,
  onDeleteTrade,
}: InteractiveMarketChartProps) {
  const chartTheme = useChartTheme();
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const measureDragRef = useRef<(() => void) | null>(null);
  const hoverClearTimerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<ChartMode>("1D");
  const [adjust, setAdjust] = useState<AdjustMode>("qfq");
  const [scaleMode, setScaleMode] = useState<ScaleMode>("linear");
  const [showVolume, setShowVolume] = useState(true);
  const [subpane, setSubpane] = useState<SubpaneIndicator>("MACD");
  const [cursorSubpaneExpanded, setCursorSubpaneExpanded] = useState(false);
  const [showCyqOverlay, setShowCyqOverlay] = useState(false);
  const [pinnedBar, setPinnedBar] = useState<{ idx: number; anchor: ViewportAnchor } | null>(null);

  const [visibleMa, setVisibleMa] = useState<Record<string, boolean>>({
    MA5: true,
    MA10: false,
    MA20: true,
    MA60: false,
    MA120: false,
    MA250: false,
  });
  const [showBoll, setShowBoll] = useState(false);
  const [showBuyTargetLine, setShowBuyTargetLine] = useState(true);
  const [showSellTargetLine, setShowSellTargetLine] = useState(true);
  const [hiddenLevelIds, setHiddenLevelIds] = useState<Set<string>>(() => new Set());
  const [showTradeMarkers, setShowTradeMarkers] = useState(true);

  const [isMeasureMode, setIsMeasureMode] = useState(false);
  const [measureRange, setMeasureRange] = useState<{ startIdx: number; endIdx: number } | null>(
    null,
  );
  const [measureAnchor, setMeasureAnchor] = useState<ViewportAnchor | null>(null);

  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTargets, setCompareTargets] = useState<CompareTargetSpec[]>([]);
  const [levelFormPrice, setLevelFormPrice] = useState<string | null>(null);
  const [tradePopover, setTradePopover] = useState<{
    barDate: string;
    anchor: ViewportAnchor;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTradePopover(null);
        setMeasureRange(null);
        setMeasureAnchor(null);
        setPinnedBar(null);
        setIsMeasureMode(false);
      } else if (
        (e.key === "e" || e.key === "E") &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        setCursorSubpaneExpanded((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      measureDragRef.current?.();
      if (hoverClearTimerRef.current !== null) {
        window.clearTimeout(hoverClearTimerRef.current);
      }
    };
  }, []);

  const isIndex = seed.asset.asset_type === "INDEX";
  const isStock = seed.asset.asset_type === "STOCK";
  const isDailyKline = mode === "1D";
  const decimals = seed.asset.asset_type === "ETF" ? 3 : 2;
  const isIntradayLine = isIntradayLineMode(mode);
  const isMinuteKline = isMinuteKlineMode(mode);
  const usesIntradayApi = isIntradayLine || isMinuteKline;
  const { isLiveApi } = useBackendAvailability();

  const klineQuery = useAssetKlineQuery(
    seed.asset.asset_id,
    { period: mode === "1W" || mode === "1M" ? mode : "1D", adjust, include_intraday: true },
    isLiveApi && !usesIntradayApi,
    { refetchInterval: pollInterval },
  );

  const intradayQuery = useAssetIntradayQuery(
    seed.asset.asset_id,
    { range: mode === "intraday_5d" ? "5D" : "1D", period: getMinutePeriodFromMode(mode) },
    isLiveApi && usesIntradayApi,
    { refetchInterval: pollInterval },
  );

  const externalKlineBars = useMemo(() => {
    if (!isLiveApi || usesIntradayApi || !klineQuery.data) return null;
    return adaptKlineBars(klineQuery.data);
  }, [isLiveApi, klineQuery.data, usesIntradayApi]);

  const externalIntradayData = useMemo(() => {
    if (!isLiveApi || !usesIntradayApi || !intradayQuery.data) return null;
    return adaptIntradayResponse(intradayQuery.data);
  }, [intradayQuery.data, isLiveApi, usesIntradayApi]);

  const vp = useChartViewport({
    seed,
    mode,
    adjust,
    scaleMode,
    decimals,
    isLiveApi,
    externalKlineBars,
    externalIntradayData,
    disablePan: isMeasureMode,
  });

  const { mainComparePct, compareOverlays } = useChartCompareData({
    targets: compareTargets,
    mainVisibleBars: vp.klineBars,
    mainIntradayBars: vp.intradayBars,
    mainIntradayPrevClose: vp.intradayData?.prevClose ?? null,
    mode,
    adjust,
    enabled: !isMinuteKline && compareTargets.length > 0,
    pollInterval,
  });

  const cyqTargetIdx = vp.windowStartIdx + vp.activeIdx;
  const cyqResult = useMemo(
    () =>
      isStock && isDailyKline && vp.allKlineBars.length > 0
        ? calcCyqDistribution(vp.allKlineBars, cyqTargetIdx)
        : null,
    [cyqTargetIdx, isDailyKline, isStock, vp.allKlineBars],
  );

  const canShowTargets = vp.isIntraday || (!isMinuteKline && adjust !== "hfq");
  const parsedBuyTarget =
    canShowTargets && targetBuyPrice && Number(targetBuyPrice) > 0 ? Number(targetBuyPrice) : null;
  const parsedSellTarget =
    canShowTargets && targetSellPrice && Number(targetSellPrice) > 0
      ? Number(targetSellPrice)
      : null;

  const tradeMarkersMap = useMemo(() => {
    if (usesIntradayApi) return new Map<number, CandleTradeGroup>();
    return mapTradesToVisibleBars(
      vp.klineBars,
      trades,
      mode === "1W" || mode === "1M" ? mode : "1D",
    );
  }, [mode, trades, usesIntradayApi, vp.klineBars]);

  const activePopoverGroup = useMemo<CandleTradeGroup | null>(() => {
    if (!tradePopover || usesIntradayApi || isIndex) return null;
    const barIdx = vp.klineBars.findIndex((b) => b.trade_date === tradePopover.barDate);
    if (barIdx === -1) return null;
    return (
      tradeMarkersMap.get(barIdx) ?? { barIdx, barDate: tradePopover.barDate, buys: [], sells: [] }
    );
  }, [isIndex, tradeMarkersMap, tradePopover, usesIntradayApi, vp.klineBars]);

  const measureStats = useMemo(
    () =>
      !vp.isIntraday && measureRange
        ? calcRangeMeasureStats(vp.klineBars, measureRange.startIdx, measureRange.endIdx, {
            isAdjustedPrice: !isIndex && !vp.isMinuteKline && adjust !== "none",
          })
        : null,
    [adjust, isIndex, measureRange, vp.isIntraday, vp.isMinuteKline, vp.klineBars],
  );

  const maLines = [
    { id: "MA5", visible: visibleMa.MA5, data: vp.ma5, color: "#3b82f6" },
    { id: "MA10", visible: visibleMa.MA10, data: vp.ma10, color: "#14b8a6" },
    { id: "MA20", visible: visibleMa.MA20, data: vp.ma20, color: "#f59e0b" },
    { id: "MA60", visible: visibleMa.MA60, data: vp.ma60, color: "#8b5cf6" },
    { id: "MA120", visible: visibleMa.MA120, data: vp.ma120, color: "#ec4899" },
    { id: "MA250", visible: visibleMa.MA250, data: vp.ma250, color: "#64748b" },
  ];

  const legendItems: TechnicalLineLegendItem[] = [
    ...(vp.isIntraday
      ? []
      : [
          ...maLines.map((m) => ({
            id: m.id,
            label: m.id,
            color: m.color,
            group: "indicator" as const,
            visible: m.visible,
            value: m.data[vp.activeIdx] ?? null,
            onToggle: () => setVisibleMa((prev) => ({ ...prev, [m.id]: !prev[m.id] })),
          })),
          {
            id: "BOLL",
            label: "BOLL(20)",
            color: "#0ea5e9",
            lineStyle: "dashed" as const,
            group: "indicator" as const,
            visible: showBoll,
            value: vp.bollMid[vp.activeIdx] ?? null,
            onToggle: () => setShowBoll((v) => !v),
          },
        ]),
    ...(parsedBuyTarget !== null
      ? [
          {
            id: "TARGET_BUY",
            label: "目标买价",
            color: "#10b981",
            lineStyle: "dashed" as const,
            group: "target" as const,
            visible: showBuyTargetLine,
            value: parsedBuyTarget,
            onToggle: () => setShowBuyTargetLine((v) => !v),
          },
        ]
      : []),
    ...(parsedSellTarget !== null
      ? [
          {
            id: "TARGET_SELL",
            label: "警戒卖价",
            color: "#f59e0b",
            lineStyle: "dashed" as const,
            group: "target" as const,
            visible: showSellTargetLine,
            value: parsedSellTarget,
            onToggle: () => setShowSellTargetLine((v) => !v),
          },
        ]
      : []),
    ...(canShowTargets
      ? priceLevels.map((lvl) => ({
          id: lvl.id,
          label:
            lvl.label ||
            (lvl.kind === "SUPPORT" ? "支撑位" : lvl.kind === "RESISTANCE" ? "压力位" : "参考线"),
          color: lvl.color,
          lineStyle: "dashed" as const,
          group: "level" as const,
          visible: !hiddenLevelIds.has(lvl.id),
          value: Number(lvl.price),
          onToggle: () =>
            setHiddenLevelIds((prev) => {
              const next = new Set(prev);
              if (next.has(lvl.id)) next.delete(lvl.id);
              else next.add(lvl.id);
              return next;
            }),
          onRemove: onUpdatePriceLevels
            ? () => onUpdatePriceLevels(priceLevels.filter((x) => x.id !== lvl.id))
            : undefined,
        }))
      : []),
  ];

  const currentSvgH = showVolume ? CHART_GEOMETRY.svgH : CHART_GEOMETRY.svgHNoVol;
  const activeQuery = usesIntradayApi ? intradayQuery : klineQuery;
  const isFetchingChart =
    isLiveApi &&
    (isParentSyncing ||
      activeQuery.isLoading ||
      activeQuery.isPlaceholderData ||
      activeQuery.data?.freshness?.sync_status === "SYNCING");
  const isColdLoadingChart =
    isLiveApi &&
    vp.barsCount === 0 &&
    (activeQuery.isLoading ||
      activeQuery.isFetching ||
      isParentSyncing ||
      activeQuery.data?.freshness?.sync_status === "SYNCING");

  const startMeasureDrag = (event: React.MouseEvent<SVGSVGElement>) => {
    const svgEl = event.currentTarget;
    const rect = svgEl.getBoundingClientRect();
    const startIdx = vp.getIndexFromClientX(event.clientX, rect);
    setMeasureRange({ startIdx, endIdx: startIdx });
    setMeasureAnchor({ clientX: event.clientX, clientY: event.clientY });

    const onMove = (moveEv: MouseEvent) => {
      const idx = vp.getIndexFromClientX(moveEv.clientX, rect);
      setMeasureRange({ startIdx, endIdx: idx });
      setMeasureAnchor({ clientX: moveEv.clientX, clientY: moveEv.clientY });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      measureDragRef.current = null;
    };
    measureDragRef.current?.();
    measureDragRef.current = onUp;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const openPopoverAtPoint = (barDate: string, clientX: number, clientY: number) => {
    setTradePopover({
      barDate,
      anchor: { clientX, clientY },
    });
  };

  const cancelScheduledHoverClear = () => {
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current);
      hoverClearTimerRef.current = null;
    }
  };

  const scheduleHoverClear = () => {
    cancelScheduledHoverClear();
    hoverClearTimerRef.current = window.setTimeout(() => {
      hoverClearTimerRef.current = null;
      if (!pinnedBar && !measureRange && !tradePopover) {
        vp.clearHover();
      }
    }, 120);
  };

  /**
   * K 线左键三态点击状态机：
   * S0（自由）→ 点 A 进入 S1（单柱固定可操作）；
   * S1（固定 A）→ 再点 A 回 S0，点 B(≠A) 进入 S2（区间统计并替换详细卡片）；
   * S2（区间统计）→ 再点任意 K 线回 S0。
   */
  const handleBarClick = (clickedIdx: number, clientX: number, clientY: number) => {
    if (vp.isIntraday || compareOverlays.length > 0) return;

    if (measureRange) {
      setMeasureRange(null);
      setMeasureAnchor(null);
      setPinnedBar(null);
      vp.setHoverIdx(clickedIdx);
      return;
    }

    if (pinnedBar) {
      if (pinnedBar.idx === clickedIdx) {
        setPinnedBar(null);
        return;
      }
      setMeasureRange({
        startIdx: Math.min(pinnedBar.idx, clickedIdx),
        endIdx: Math.max(pinnedBar.idx, clickedIdx),
      });
      setMeasureAnchor({ clientX, clientY });
      setPinnedBar(null);
      return;
    }

    setPinnedBar({ idx: clickedIdx, anchor: { clientX, clientY } });
    vp.setHoverIdx(clickedIdx);
  };

  const handleStartResizeMeasureEdge = (
    edge: "start" | "end",
    event: React.MouseEvent<SVGGElement>,
  ) => {
    if (!measureRange) return;
    const svgEl = event.currentTarget.ownerSVGElement;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const fixedIdx = edge === "start" ? measureRange.endIdx : measureRange.startIdx;

    const onMove = (moveEv: MouseEvent) => {
      const nextIdx = vp.getIndexFromClientX(moveEv.clientX, rect);
      setMeasureRange({
        startIdx: Math.min(fixedIdx, nextIdx),
        endIdx: Math.max(fixedIdx, nextIdx),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      measureDragRef.current = null;
    };
    measureDragRef.current?.();
    measureDragRef.current = onUp;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleSvgMouseDown = (event: React.MouseEvent<SVGSVGElement>) => {
    if (event.button === 0 && !vp.isIntraday && (isMeasureMode || event.shiftKey)) {
      event.preventDefault();
      setTradePopover(null);
      setPinnedBar(null);
      startMeasureDrag(event);
      return;
    }
    if (tradePopover) setTradePopover(null);
    vp.handleSvgMouseDown(event, currentSvgH, handleBarClick);
  };

  const handleSvgContextMenu = (event: React.MouseEvent<SVGSVGElement>) => {
    if (usesIntradayApi || isIndex || vp.barsCount === 0) return;
    event.preventDefault();
    const barIdx = vp.getIndexFromClientX(
      event.clientX,
      event.currentTarget.getBoundingClientRect(),
    );
    const targetBar = vp.klineBars[barIdx];
    if (targetBar) openPopoverAtPoint(targetBar.trade_date, event.clientX, event.clientY);
  };

  // 交互锁定优先级：1. 右键快捷买卖卡 2. S1 单柱固定态 3. S2 区间统计态 4. S0 纯悬停跟随（pointer-events-none 绝不闪烁）
  const isStackInteractive = Boolean(activePopoverGroup || pinnedBar || measureStats);
  const stackAnchor: ViewportAnchor | null = activePopoverGroup
    ? (tradePopover?.anchor ?? null)
    : pinnedBar
      ? pinnedBar.anchor
      : measureStats && measureAnchor
        ? measureAnchor
        : vp.pointerPos;

  const cursorSubpaneSnapshot = useMemo<CursorSubpaneSnapshot | null>(() => {
    if (vp.isIntraday || !vp.activeKlineBar) return null;
    const i = vp.activeIdx;
    return {
      volMa5: vp.volMa5[i] ?? null,
      volMa10: vp.volMa10[i] ?? null,
      dif: vp.macd.dif[i] ?? null,
      dea: vp.macd.dea[i] ?? null,
      macdHist: vp.macd.hist[i] ?? null,
      rsi6: vp.rsi.rsi6[i] ?? null,
      rsi12: vp.rsi.rsi12[i] ?? null,
      rsi24: vp.rsi.rsi24[i] ?? null,
      k: vp.kdj.k[i] ?? null,
      d: vp.kdj.d[i] ?? null,
      j: vp.kdj.j[i] ?? null,
      turnoverRate: vp.activeKlineBar.turnover_rate ?? null,
    };
  }, [vp]);

  // S2 区间统计态下，区间统计卡片直接替换详细数据卡片
  const showCursorCard = Boolean(
    !vp.isIntraday &&
    !vp.isPanning &&
    !measureStats &&
    compareOverlays.length === 0 &&
    vp.activeKlineBar &&
    vp.klineCursorInspection,
  );
  const hasStackContent = Boolean(showCursorCard || measureStats || activePopoverGroup);

  return (
    <div className="surface-card relative overflow-hidden p-4 sm:p-5">
      <TopLoadingBar active={isFetchingChart} />
      <ChartToolbar
        mode={mode}
        adjust={adjust}
        scaleMode={scaleMode}
        isIntraday={vp.isIntraday}
        isMinuteKline={isMinuteKline}
        isIndex={isIndex}
        tradesCount={trades.length}
        showTradeMarkers={showTradeMarkers}
        isMeasureMode={isMeasureMode}
        compareCount={compareTargets.length}
        isViewModified={vp.isViewModified}
        onChangeMode={(next) => {
          setMode(next);
          setTradePopover(null);
          setPinnedBar(null);
          setMeasureRange(null);
          setMeasureAnchor(null);
          vp.resetForMode(next);
        }}
        onChangeAdjust={(next) => {
          setAdjust(next);
          setTradePopover(null);
          setPinnedBar(null);
          vp.resetPanOnly();
        }}
        onToggleScaleMode={() => setScaleMode((s) => (s === "linear" ? "log" : "linear"))}
        onToggleTradeMarkers={() => setShowTradeMarkers((v) => !v)}
        onToggleMeasureMode={() => {
          setIsMeasureMode((v) => {
            if (v) {
              setMeasureRange(null);
              setMeasureAnchor(null);
            }
            return !v;
          });
        }}
        onToggleComparePanel={() => setCompareOpen((v) => !v)}
        onResetViewport={vp.resetViewport}
      />

      {compareOpen && !isMinuteKline ? (
        <div className="mt-2.5">
          <ChartComparePopover
            currentAssetId={seed.asset.asset_id}
            currentIndustry={seed.asset.industry_name}
            isIntraday={vp.isIntraday}
            targets={compareTargets}
            onAddTarget={(spec) => setCompareTargets((prev) => [...prev, spec])}
            onRemoveTarget={(aid) =>
              setCompareTargets((prev) => prev.filter((x) => x.assetId !== aid))
            }
            onClose={() => setCompareOpen(false)}
          />
        </div>
      ) : null}

      {levelFormPrice !== null && onUpdatePriceLevels ? (
        <div className="mt-2.5">
          <PriceLevelInlineForm
            initialPrice={levelFormPrice}
            onSave={(item) => {
              onUpdatePriceLevels([...priceLevels, item]);
              setLevelFormPrice(null);
            }}
            onCancel={() => setLevelFormPrice(null)}
          />
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <ChartHudReadout
          assetType={seed.asset.asset_type}
          decimals={decimals}
          isIntraday={vp.isIntraday}
          adjust={adjust}
          intradayData={vp.intradayData}
          activeIntradayBar={vp.activeIntradayBar}
          activeKlineBar={vp.activeKlineBar}
          klineCursorInspection={vp.klineCursorInspection}
          hasTargetPrices={Boolean(targetBuyPrice || targetSellPrice)}
        />
        {isFetchingChart && vp.barsCount > 0 ? (
          <SyncStatusPill label="同步最新行情" className="shrink-0" />
        ) : null}
      </div>

      <ChartCompareHud
        mainName={seed.asset.name}
        mainComparePct={mainComparePct}
        compareOverlays={compareOverlays}
        activeIdx={vp.activeIdx}
        onRemoveTarget={(aid) => setCompareTargets((prev) => prev.filter((x) => x.assetId !== aid))}
      />

      <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          {vp.barsCount > 0 ? (
            <AxisDensityWheel
              orientation="vertical"
              label="纵轴密度"
              value={vp.yScale}
              min={0.25}
              max={1}
              valueText={`${Math.round(vp.yScale * 100)}%`}
              visualOffset={vp.yScale * 120}
              onDelta={(delta) =>
                vp.setYScale((prev) => Math.max(0.25, Math.min(1, prev + delta * 0.004)))
              }
              onReset={() => vp.setYScale(0.85)}
            />
          ) : null}

          <div className="min-w-0 flex-1">
            <div ref={canvasWrapRef} className="relative w-full select-none">
              {isColdLoadingChart ? (
                <div className="flex h-[320px] items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/35 sm:h-[360px]">
                  <LoadingSpinnerRing
                    label={usesIntradayApi ? "正在拉取分钟行情数据" : "正在加载历史 K 线数据"}
                  />
                </div>
              ) : vp.barsCount === 0 ? (
                <div className="flex h-[320px] items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/25 text-xs text-[var(--text-muted)] sm:h-[360px]">
                  {usesIntradayApi
                    ? "当前暂无可用分钟行情数据（非交易日或数据通道冷却中）"
                    : "当前暂无可用历史 K 线数据"}
                </div>
              ) : (
                <div
                  className={cn("transition-opacity duration-150", isFetchingChart && "opacity-75")}
                >
                  <ChartSvgCanvas
                    chartTheme={chartTheme}
                    mode={mode}
                    isIntraday={vp.isIntraday}
                    isIndex={isIndex}
                    decimals={decimals}
                    showVolume={showVolume}
                    intradayData={vp.intradayData}
                    intradayTimeline={vp.intradayTimeline}
                    intradayBars={vp.intradayBars}
                    klineBars={vp.klineBars}
                    maLines={maLines}
                    bollUpper={vp.bollUpper}
                    bollMid={vp.bollMid}
                    bollLower={vp.bollLower}
                    showBoll={showBoll}
                    volMa5={vp.volMa5}
                    volMa10={vp.volMa10}
                    priceLevels={canShowTargets ? priceLevels : []}
                    hiddenLevelIds={hiddenLevelIds}
                    pinnedBarIdx={pinnedBar?.idx ?? null}
                    measureRange={measureRange}
                    onStartResizeMeasureEdge={handleStartResizeMeasureEdge}
                    compareOverlays={compareOverlays}
                    mainComparePct={mainComparePct}
                    barsCount={vp.barsCount}
                    windowStartIdx={vp.windowStartIdx}
                    activeIdx={vp.activeIdx}
                    minPrice={vp.minPrice}
                    maxPrice={vp.maxPrice}
                    maxVol={vp.maxVol}
                    buyTargetNum={showBuyTargetLine ? parsedBuyTarget : null}
                    sellTargetNum={showSellTargetLine ? parsedSellTarget : null}
                    yTicks={vp.yTicks}
                    xTickIndices={vp.xTickIndices}
                    hoverIdx={vp.hoverIdx}
                    rawCursorPrice={vp.rawCursorPrice}
                    isPanning={vp.isPanning}
                    isMeasureMode={isMeasureMode}
                    klineCursorInspection={vp.klineCursorInspection}
                    showTradeMarkers={showTradeMarkers}
                    tradeMarkersMap={tradeMarkersMap}
                    selectedTradeBarDate={tradePopover?.barDate ?? null}
                    onSelectTradeGroup={(group, ev) =>
                      openPopoverAtPoint(group.barDate, ev.clientX, ev.clientY)
                    }
                    cyqResult={cyqResult}
                    showCyqOverlay={showCyqOverlay}
                    priceToY={vp.priceToY}
                    idxToX={vp.idxToX}
                    onMouseDown={handleSvgMouseDown}
                    onMouseMove={(ev) => {
                      cancelScheduledHoverClear();
                      if (pinnedBar && !measureRange && !activePopoverGroup) {
                        vp.handleVerticalOnlyMove(ev, currentSvgH);
                      } else if (!pinnedBar && !measureRange && !activePopoverGroup) {
                        vp.handleMouseMove(ev, currentSvgH);
                      }
                    }}
                    onContextMenu={handleSvgContextMenu}
                    onMouseLeave={scheduleHoverClear}
                    onDoubleClick={() => vp.resetViewport()}
                  />
                </div>
              )}

              <ChartFloatingStack
                anchor={stackAnchor}
                interactive={isStackInteractive}
                hasContent={hasStackContent}
                onMouseEnter={cancelScheduledHoverClear}
              >
                {showCursorCard && vp.activeKlineBar && vp.klineCursorInspection ? (
                  <KlineCursorTooltip
                    embedded
                    pinned={Boolean(pinnedBar)}
                    bar={vp.activeKlineBar}
                    inspection={vp.klineCursorInspection}
                    decimals={decimals}
                    subpaneSnapshot={cursorSubpaneSnapshot}
                    expanded={cursorSubpaneExpanded}
                    onToggleExpand={() => setCursorSubpaneExpanded((v) => !v)}
                    candleTrades={
                      !usesIntradayApi && showTradeMarkers
                        ? tradeMarkersMap.get(vp.activeIdx)
                        : undefined
                    }
                  />
                ) : null}
                {measureStats ? (
                  <RangeMeasureCard
                    stats={measureStats}
                    decimals={decimals}
                    onClear={() => {
                      setMeasureRange(null);
                      setMeasureAnchor(null);
                    }}
                  />
                ) : null}
                {activePopoverGroup ? (
                  <TradeMarkerPopover
                    embedded
                    group={activePopoverGroup}
                    assetType={seed.asset.asset_type}
                    mode={mode}
                    adjust={adjust}
                    defaultPrice={(
                      vp.klineBars[activePopoverGroup.barIdx]?.close ?? Number(seed.quote.close)
                    ).toFixed(decimals)}
                    onClose={() => setTradePopover(null)}
                    onAddPriceLevel={
                      canShowTargets && onUpdatePriceLevels
                        ? (p) => {
                            setLevelFormPrice(p);
                            setTradePopover(null);
                          }
                        : undefined
                    }
                    onQuickAdd={(presetDate, presetPrice) => {
                      setTradePopover(null);
                      onQuickAddTrade?.(presetDate, presetPrice);
                    }}
                    onEditTrade={(record) => {
                      setTradePopover(null);
                      onEditTrade?.(record);
                    }}
                    onDeleteTrade={onDeleteTrade}
                  />
                ) : null}
              </ChartFloatingStack>
            </div>

            {vp.barsCount > 0 ? (
              <div className="mt-1.5 flex justify-center">
                <AxisDensityWheel
                  orientation="horizontal"
                  label="横轴密度"
                  value={vp.sliceCount}
                  min={vp.minVisibleBars}
                  max={vp.maxVisibleBars}
                  valueText={`${vp.sliceCount} ${vp.isIntraday ? "点" : "根"}`}
                  visualOffset={vp.sliceCount * 2}
                  onDelta={(delta) =>
                    vp.setVisibleBars((prev) =>
                      Math.max(vp.minVisibleBars, Math.min(vp.maxVisibleBars, prev + delta * 0.5)),
                    )
                  }
                  onReset={vp.resetViewport}
                />
              </div>
            ) : null}
          </div>
        </div>

        <ChartRightSidebar
          isIntraday={vp.isIntraday}
          isIndex={isIndex}
          isStock={isStock}
          isDailyKline={isDailyKline}
          chartTheme={chartTheme}
          items={legendItems}
          decimals={decimals}
          canAddLevel={canShowTargets && Boolean(onUpdatePriceLevels)}
          onQuickAddLevel={() =>
            setLevelFormPrice(
              ((vp.activeKlineBar?.close ?? Number(seed.quote.close)) || 10).toFixed(decimals),
            )
          }
          realtimeSnapshot={realtimeSnapshot}
          prevClose={vp.intradayData?.prevClose ?? Number(seed.quote.prev_close)}
          cyq={cyqResult}
          showCyqOverlay={showCyqOverlay}
          onToggleCyqOverlay={() => setShowCyqOverlay((v) => !v)}
          onSwitchToDailyKline={() => {
            setMode("1D");
            setTradePopover(null);
            setPinnedBar(null);
            setMeasureRange(null);
            setMeasureAnchor(null);
            vp.resetForMode("1D");
          }}
        />
      </div>

      {!vp.isIntraday && vp.barsCount > 0 ? (
        <ChartSubpaneCanvas
          chartTheme={chartTheme}
          indicator={subpane}
          showVolume={showVolume}
          isIndex={isIndex}
          isMinuteKline={isMinuteKline}
          visibleBars={vp.klineBars}
          macd={vp.macd}
          rsi={vp.rsi}
          kdj={vp.kdj}
          barsCount={vp.barsCount}
          activeIdx={vp.activeIdx}
          hoverIdx={vp.hoverIdx}
          idxToX={vp.idxToX}
          onToggleVolume={() => setShowVolume((v) => !v)}
          onChangeIndicator={setSubpane}
        />
      ) : null}
    </div>
  );
}
