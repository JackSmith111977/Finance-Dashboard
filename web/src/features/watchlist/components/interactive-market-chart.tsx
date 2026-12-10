"use client";

import { useMemo, useRef, useState } from "react";

import {
  LoadingSpinnerRing,
  SyncStatusPill,
  TopLoadingBar,
} from "@/components/ui/loading-feedback";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import { adaptIntradayResponse, adaptKlineBars } from "../api/adapters";
import { useAssetIntradayQuery, useAssetKlineQuery, useBackendAvailability } from "../api/hooks";
import type { TradeRecord } from "../mock-data";
import { AxisDensityWheel } from "./market-chart/axis-density-wheel";
import { ChartHudReadout } from "./market-chart/chart-hud-readout";
import {
  ChartIndicatorLegend,
  type TechnicalLineLegendItem,
} from "./market-chart/chart-indicator-legend";
import { ChartSvgCanvas } from "./market-chart/chart-svg-canvas";
import { ChartToolbar } from "./market-chart/chart-toolbar";
import { computePopoverRect, computeTooltipRect } from "./market-chart/floating-layout";
import { KlineCursorTooltip } from "./market-chart/kline-cursor-tooltip";
import { type CandleTradeGroup, mapTradesToVisibleBars } from "./market-chart/trade-markers";
import { TradeMarkerPopover } from "./market-chart/trade-marker-popover";
import {
  type AdjustMode,
  CHART_GEOMETRY,
  type ChartAssetSeedInput,
  type ChartMode,
} from "./market-chart/types";
import { useChartViewport } from "./market-chart/use-chart-viewport";

export type { AdjustMode, ChartAssetSeedInput, ChartMode };

interface TradePopoverAnchor {
  barDate: string;
  anchorX: number;
  anchorY: number;
  containerW: number;
  containerH: number;
}

interface InteractiveMarketChartProps {
  seed: ChartAssetSeedInput;
  targetBuyPrice: string | null;
  targetSellPrice: string | null;
  trades?: TradeRecord[];
  isParentSyncing?: boolean;
  onQuickAddTrade?: (presetDate: string, presetPrice: string) => void;
  onEditTrade?: (record: TradeRecord) => void;
  onDeleteTrade?: (tradeId: string) => void;
}

/**
 * 标的行情主交互图表编排壳（分时/5日/日周月K + 无级双轴滚轮 + 2D 拖动 + 右键查买卖 + 右侧技术线图例）。
 */
export function InteractiveMarketChart({
  seed,
  targetBuyPrice,
  targetSellPrice,
  trades = [],
  isParentSyncing = false,
  onQuickAddTrade,
  onEditTrade,
  onDeleteTrade,
}: InteractiveMarketChartProps) {
  const chartTheme = useChartTheme();
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<ChartMode>("1D");
  const [adjust, setAdjust] = useState<AdjustMode>("qfq");
  const [showMa5, setShowMa5] = useState(true);
  const [showMa20, setShowMa20] = useState(true);
  const [showMa60, setShowMa60] = useState(false);
  const [showBuyTargetLine, setShowBuyTargetLine] = useState(true);
  const [showSellTargetLine, setShowSellTargetLine] = useState(true);
  const [showTradeMarkers, setShowTradeMarkers] = useState(true);
  const [tradePopover, setTradePopover] = useState<TradePopoverAnchor | null>(null);

  const isIndex = seed.asset.asset_type === "INDEX";
  const decimals = seed.asset.asset_type === "ETF" ? 3 : 2;
  const isIntradayMode = mode === "intraday_1d" || mode === "intraday_5d";
  const { isLiveApi } = useBackendAvailability();

  const klineQuery = useAssetKlineQuery(
    seed.asset.asset_id,
    {
      period: isIntradayMode ? "1D" : mode,
      adjust,
      include_intraday: true,
    },
    isLiveApi && !isIntradayMode,
  );

  const intradayQuery = useAssetIntradayQuery(
    seed.asset.asset_id,
    {
      range: mode === "intraday_5d" ? "5D" : "1D",
      period: 1,
    },
    isLiveApi && isIntradayMode,
  );

  const externalKlineBars = useMemo(() => {
    if (!isLiveApi || isIntradayMode || !klineQuery.data) return null;
    return adaptKlineBars(klineQuery.data);
  }, [isIntradayMode, isLiveApi, klineQuery.data]);

  const externalIntradayData = useMemo(() => {
    if (!isLiveApi || !isIntradayMode || !intradayQuery.data) return null;
    return adaptIntradayResponse(intradayQuery.data);
  }, [intradayQuery.data, isIntradayMode, isLiveApi]);

  const vp = useChartViewport({
    seed,
    mode,
    adjust,
    decimals,
    isLiveApi,
    externalKlineBars,
    externalIntradayData,
  });

  const canShowTargets = vp.isIntraday || adjust !== "hfq";
  const parsedBuyTarget =
    canShowTargets && targetBuyPrice && Number(targetBuyPrice) > 0 ? Number(targetBuyPrice) : null;
  const parsedSellTarget =
    canShowTargets && targetSellPrice && Number(targetSellPrice) > 0
      ? Number(targetSellPrice)
      : null;
  const buyTargetNum = showBuyTargetLine ? parsedBuyTarget : null;
  const sellTargetNum = showSellTargetLine ? parsedSellTarget : null;

  const tradeMarkersMap = useMemo(() => {
    if (mode === "intraday_1d" || mode === "intraday_5d") {
      return new Map<number, CandleTradeGroup>();
    }
    return mapTradesToVisibleBars(vp.klineBars, trades, mode);
  }, [mode, trades, vp.klineBars]);

  const activePopoverGroup = useMemo<CandleTradeGroup | null>(() => {
    if (!tradePopover || vp.isIntraday || isIndex) return null;
    const barIdx = vp.klineBars.findIndex((b) => b.trade_date === tradePopover.barDate);
    if (barIdx === -1) return null;
    return (
      tradeMarkersMap.get(barIdx) ?? {
        barIdx,
        barDate: tradePopover.barDate,
        buys: [],
        sells: [],
      }
    );
  }, [isIndex, tradeMarkersMap, tradePopover, vp.isIntraday, vp.klineBars]);

  const activeCandleTrades =
    !vp.isIntraday && showTradeMarkers ? tradeMarkersMap.get(vp.activeIdx) : undefined;

  const legendItems: TechnicalLineLegendItem[] = [
    ...(vp.isIntraday
      ? []
      : [
          {
            id: "MA5",
            label: "MA5",
            color: "#3b82f6",
            group: "indicator" as const,
            visible: showMa5,
            value: vp.ma5[vp.activeIdx] ?? null,
            onToggle: () => setShowMa5((v) => !v),
          },
          {
            id: "MA20",
            label: "MA20",
            color: "#f59e0b",
            group: "indicator" as const,
            visible: showMa20,
            value: vp.ma20[vp.activeIdx] ?? null,
            onToggle: () => setShowMa20((v) => !v),
          },
          {
            id: "MA60",
            label: "MA60",
            color: "#8b5cf6",
            group: "indicator" as const,
            visible: showMa60,
            value: vp.ma60[vp.activeIdx] ?? null,
            onToggle: () => setShowMa60((v) => !v),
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
  ];

  const handleSelectTradeBadge = (
    group: CandleTradeGroup,
    event: React.MouseEvent<SVGGElement>,
  ) => {
    if (event.type === "click" && tradePopover?.barDate === group.barDate) {
      setTradePopover(null);
      return;
    }
    const rect = canvasWrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTradePopover({
      barDate: group.barDate,
      anchorX: event.clientX - rect.left,
      anchorY: event.clientY - rect.top,
      containerW: rect.width,
      containerH: rect.height,
    });
  };

  const handleSvgContextMenu = (event: React.MouseEvent<SVGSVGElement>) => {
    if (vp.isIntraday || isIndex || vp.barsCount === 0) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const { svgW, padL, plotW } = CHART_GEOMETRY;
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const relX = (px / rect.width) * svgW;
    const clampedX = Math.max(padL, Math.min(padL + plotW, relX));
    const ratio = (clampedX - padL) / plotW;
    const idx = Math.min(vp.barsCount - 1, Math.max(0, Math.floor(ratio * vp.barsCount)));
    const bar = vp.klineBars[idx];
    if (!bar) return;
    setTradePopover({
      barDate: bar.trade_date,
      anchorX: px,
      anchorY: py,
      containerW: rect.width,
      containerH: rect.height,
    });
  };

  const popoverTradeCount = activePopoverGroup
    ? activePopoverGroup.buys.length + activePopoverGroup.sells.length
    : 0;
  const popoverRect =
    activePopoverGroup && tradePopover
      ? computePopoverRect(
          { x: tradePopover.anchorX, y: tradePopover.anchorY },
          {
            width: 296,
            height: popoverTradeCount === 0 ? 156 : Math.min(350, 128 + popoverTradeCount * 58),
          },
          { width: tradePopover.containerW, height: tradePopover.containerH },
        )
      : null;

  const tooltipRect =
    !vp.isPanning && vp.klineCursorInspection && vp.activeKlineBar && vp.pointerPos
      ? computeTooltipRect(
          { x: vp.pointerPos.x, y: vp.pointerPos.y },
          { width: 236, height: activeCandleTrades ? 295 : 228 },
          { width: vp.pointerPos.width, height: vp.pointerPos.height },
          popoverRect,
        )
      : null;

  const popoverDefaultPrice = activePopoverGroup
    ? (vp.klineBars[activePopoverGroup.barIdx]?.close.toFixed(decimals) ?? "")
    : "";

  const activeQuery = isIntradayMode ? intradayQuery : klineQuery;
  const isChartLoading = isLiveApi && activeQuery.isLoading;
  const isChartFetching = isLiveApi && activeQuery.isFetching;
  const showChartSpinner =
    isLiveApi &&
    (isChartLoading ||
      (isChartFetching && vp.barsCount === 0) ||
      (isParentSyncing && vp.barsCount === 0));
  const showChartDim = isChartFetching && vp.barsCount > 0;

  return (
    <div className="surface-card relative p-5">
      <TopLoadingBar active={isChartFetching || isParentSyncing} />

      <div className="relative">
        <ChartToolbar
          mode={mode}
          adjust={adjust}
          isIntraday={vp.isIntraday}
          isIndex={isIndex}
          tradesCount={trades.length}
          showTradeMarkers={showTradeMarkers}
          isViewModified={vp.isViewModified}
          onChangeMode={(next) => {
            setMode(next);
            setTradePopover(null);
            vp.resetForMode(next);
          }}
          onChangeAdjust={(next) => {
            setAdjust(next);
            setTradePopover(null);
            vp.resetPanOnly();
          }}
          onToggleTradeMarkers={() => setShowTradeMarkers((v) => !v)}
          onResetViewport={vp.resetViewport}
        />
        {isChartFetching ? (
          <div className="mt-2 flex justify-end lg:mt-0 lg:mb-1">
            <SyncStatusPill label="拉取图表数据" />
          </div>
        ) : null}
      </div>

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

      <div className="mt-2 flex flex-col gap-2.5 select-none lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <AxisDensityWheel
            orientation="vertical"
            label="纵轴"
            value={vp.yScale}
            min={0.25}
            max={1.0}
            valueText={`${Math.round(vp.yScale * 100)}%`}
            visualOffset={(vp.yScale - 0.85) * 140}
            onDelta={(delta) =>
              vp.setYScale((prev) => Math.max(0.25, Math.min(1.0, prev - delta * 0.0018)))
            }
            onReset={() => vp.setYScale(0.85)}
          />

          <div className="min-w-0 flex-1">
            <div
              ref={canvasWrapRef}
              className={cn(
                "relative transition-opacity duration-150",
                showChartDim && "opacity-65",
              )}
            >
              {showChartSpinner ? (
                <div className="relative flex aspect-[900/380] w-full items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20">
                  <div
                    className="pointer-events-none absolute inset-x-4 top-6 bottom-12 flex flex-col justify-between opacity-50"
                    aria-hidden="true"
                  >
                    <div className="border-t border-dashed border-[var(--hairline)]" />
                    <div className="border-t border-dashed border-[var(--hairline)]" />
                    <div className="border-t border-dashed border-[var(--hairline)]" />
                    <div className="border-t border-dashed border-[var(--hairline)]" />
                  </div>
                  <LoadingSpinnerRing
                    label={isIntradayMode ? "正在加载分时数据..." : "正在加载 K 线数据..."}
                  />
                </div>
              ) : (
                <ChartSvgCanvas
                  chartTheme={chartTheme}
                  mode={mode}
                  isIntraday={vp.isIntraday}
                  isIndex={isIndex}
                  decimals={decimals}
                  intradayData={vp.intradayData}
                  intradayBars={vp.intradayBars}
                  klineBars={vp.klineBars}
                  ma5={vp.ma5}
                  ma20={vp.ma20}
                  ma60={vp.ma60}
                  showMa5={showMa5}
                  showMa20={showMa20}
                  showMa60={showMa60}
                  barsCount={vp.barsCount}
                  windowStartIdx={vp.windowStartIdx}
                  activeIdx={vp.activeIdx}
                  minPrice={vp.minPrice}
                  maxPrice={vp.maxPrice}
                  maxVol={vp.maxVol}
                  buyTargetNum={buyTargetNum}
                  sellTargetNum={sellTargetNum}
                  yTicks={vp.yTicks}
                  xTickIndices={vp.xTickIndices}
                  hoverIdx={vp.hoverIdx}
                  rawCursorPrice={vp.rawCursorPrice}
                  isPanning={vp.isPanning}
                  klineCursorInspection={vp.klineCursorInspection}
                  showTradeMarkers={!isIndex && showTradeMarkers}
                  tradeMarkersMap={tradeMarkersMap}
                  selectedTradeBarDate={activePopoverGroup?.barDate ?? null}
                  onSelectTradeGroup={handleSelectTradeBadge}
                  priceToY={vp.priceToY}
                  idxToX={vp.idxToX}
                  onMouseDown={vp.handleSvgMouseDown}
                  onMouseMove={vp.handleMouseMove}
                  onContextMenu={handleSvgContextMenu}
                  onMouseLeave={vp.clearHover}
                  onDoubleClick={vp.resetViewport}
                />
              )}

              {tooltipRect && vp.klineCursorInspection && vp.activeKlineBar ? (
                <KlineCursorTooltip
                  bar={vp.activeKlineBar}
                  inspection={vp.klineCursorInspection}
                  decimals={decimals}
                  position={{ left: tooltipRect.left, top: tooltipRect.top }}
                  candleTrades={activeCandleTrades}
                />
              ) : null}

              {popoverRect && activePopoverGroup ? (
                <TradeMarkerPopover
                  group={activePopoverGroup}
                  assetType={seed.asset.asset_type}
                  mode={mode}
                  adjust={adjust}
                  position={{ left: popoverRect.left, top: popoverRect.top }}
                  defaultPrice={popoverDefaultPrice}
                  onMouseEnter={vp.clearHover}
                  onClose={() => setTradePopover(null)}
                  onQuickAdd={onQuickAddTrade}
                  onEditTrade={onEditTrade}
                  onDeleteTrade={onDeleteTrade}
                />
              ) : null}
            </div>

            <div className="mt-2.5 flex justify-center">
              <AxisDensityWheel
                orientation="horizontal"
                label="横轴"
                value={vp.barsCount}
                min={vp.minVisibleBars}
                max={vp.maxVisibleBars}
                valueText={vp.isIntraday ? `${vp.barsCount}点` : `${vp.barsCount}根`}
                visualOffset={(vp.visibleBars - vp.defaultBars) * 1.2}
                onDelta={(delta) =>
                  vp.setVisibleBars((prev) =>
                    Math.max(vp.minVisibleBars, Math.min(vp.maxVisibleBars, prev + delta * 0.25)),
                  )
                }
                onReset={() => vp.setVisibleBars(vp.defaultBars)}
              />
            </div>
          </div>
        </div>

        {legendItems.length > 0 ? (
          <ChartIndicatorLegend items={legendItems} decimals={decimals} />
        ) : null}
      </div>
    </div>
  );
}
