"use client";

import { useId } from "react";

import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import type { IntradayBar, KlineBar, PriceLevelItem } from "../../mock-data";
import { ChartExtraOverlays } from "./chart-extra-overlays";
import { ChartCrosshairOverlay, ChartTargetRulersOverlay } from "./chart-svg-overlays";
import { ChartTradeMarkersOverlay } from "./chart-trade-markers-overlay";
import type { CyqResult } from "./cyq-calculator";
import { CyqSvgOverlay } from "./cyq-svg-overlay";
import type { IntradayTimelineLayout } from "./intraday-schedule";
import type { CandleTradeGroup } from "./trade-markers";
import {
  CHART_GEOMETRY,
  type ChartMode,
  type CompareOverlayItem,
  type KlineCursorInspection,
} from "./types";
import { createPriceAxisMappers } from "./viewport-math";

function formatCompactVol(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "0";
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(0)}万`;
  return `${Math.round(v)}`;
}

function buildVolPath(
  values: Array<number | null>,
  idxToX: (idx: number) => number,
  maxVol: number,
  volBottom: number,
  volH: number,
): string {
  let started = false;
  return values
    .map((val, idx) => {
      if (val === null || !Number.isFinite(val)) {
        started = false;
        return "";
      }
      const cmd = started ? "L" : "M";
      started = true;
      const y = volBottom - (val / Math.max(1, maxVol)) * volH;
      return `${cmd}${idxToX(idx).toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(" ");
}

interface ChartSvgCanvasProps {
  chartTheme: ChartThemeConfig;
  mode: ChartMode;
  isIntraday: boolean;
  isIndex: boolean;
  decimals: number;
  showVolume: boolean;
  intradayData: { prevClose: number; bars: IntradayBar[] } | null;
  intradayTimeline?: IntradayTimelineLayout | null;
  intradayBars: IntradayBar[];
  klineBars: KlineBar[];
  maLines: Array<{ id: string; visible: boolean; data: Array<number | null>; color: string }>;
  bollUpper: Array<number | null>;
  bollMid: Array<number | null>;
  bollLower: Array<number | null>;
  showBoll: boolean;
  volMa5: Array<number | null>;
  volMa10: Array<number | null>;
  priceLevels: PriceLevelItem[];
  hiddenLevelIds: Set<string>;
  pinnedBarIdx?: number | null;
  measureRange: { startIdx: number; endIdx: number } | null;
  onStartResizeMeasureEdge?: (edge: "start" | "end", event: React.MouseEvent<SVGGElement>) => void;
  compareOverlays: CompareOverlayItem[];
  mainComparePct: Array<number | null> | null;
  barsCount: number;
  windowStartIdx: number;
  activeIdx: number;
  minPrice: number;
  maxPrice: number;
  maxVol: number;
  buyTargetNum: number | null;
  sellTargetNum: number | null;
  yTicks: Array<{ y: number; label: string }>;
  xTickIndices: number[];
  hoverIdx: number | null;
  rawCursorPrice: number | null;
  isPanning: boolean;
  isMeasureMode: boolean;
  klineCursorInspection: KlineCursorInspection | null;
  showTradeMarkers: boolean;
  tradeMarkersMap: Map<number, CandleTradeGroup>;
  selectedTradeBarDate: string | null;
  onSelectTradeGroup: (group: CandleTradeGroup, event: React.MouseEvent<SVGGElement>) => void;
  cyqResult?: CyqResult | null;
  showCyqOverlay?: boolean;
  priceToY: (p: number) => number;
  idxToX: (idx: number) => number;
  onMouseDown: (e: React.MouseEvent<SVGSVGElement>) => void;
  onMouseMove: (e: React.MouseEvent<SVGSVGElement>) => void;
  onContextMenu?: (e: React.MouseEvent<SVGSVGElement>) => void;
  onMouseLeave: () => void;
  onDoubleClick: (e: React.MouseEvent<SVGSVGElement>) => void;
}

/**
 * 标的行情交互 SVG 画布（支持分时/分钟K/日周月K、BOLL、多均线、VOL-MA5/MA10、区间统计与对比叠加）。
 */
export function ChartSvgCanvas(props: ChartSvgCanvasProps) {
  const {
    chartTheme,
    mode,
    isIntraday,
    isIndex,
    decimals,
    showVolume,
    intradayData,
    intradayTimeline = null,
    intradayBars,
    klineBars,
    maLines,
    bollUpper,
    bollMid,
    bollLower,
    showBoll,
    volMa5,
    volMa10,
    priceLevels,
    hiddenLevelIds,
    pinnedBarIdx = null,
    measureRange,
    onStartResizeMeasureEdge,
    compareOverlays,
    mainComparePct,
    barsCount,
    windowStartIdx,
    activeIdx,
    minPrice,
    maxPrice,
    maxVol,
    buyTargetNum,
    sellTargetNum,
    yTicks,
    xTickIndices,
    hoverIdx,
    rawCursorPrice,
    isPanning,
    isMeasureMode,
    klineCursorInspection,
    showTradeMarkers,
    tradeMarkersMap,
    selectedTradeBarDate,
    onSelectTradeGroup,
    cyqResult = null,
    showCyqOverlay = false,
    priceToY,
    idxToX,
    onMouseDown,
    onMouseMove,
    onContextMenu,
    onMouseLeave,
    onDoubleClick,
  } = props;

  const areaGradId = useId();
  const priceClipId = useId();

  const { svgW, padL, plotW, priceTop, priceBottom, priceH, volTop, volBottom, volH } =
    CHART_GEOMETRY;
  const currentSvgH = showVolume ? CHART_GEOMETRY.svgH : CHART_GEOMETRY.svgHNoVol;
  const intradayLineColor = chartTheme.seriesColors[0] ?? "#2563eb";
  const avgYellowColor = "#f59e0b";
  const isCompareMode = compareOverlays.length > 0 && mainComparePct !== null;
  const isIntradayCompare = isIntraday && isCompareMode && intradayData !== null;
  const isKlineCompare = !isIntraday && isCompareMode;
  const timelineSlotToX = (slot: number) =>
    padL + (slot / Math.max(1, (intradayTimeline?.totalSlots ?? 2) - 1)) * plotW;

  const { effectiveMinPrice, effectiveMaxPrice, effectivePriceToY, effectiveYTicks } = (() => {
    if (!isIntradayCompare || !intradayData) {
      return {
        effectiveMinPrice: minPrice,
        effectiveMaxPrice: maxPrice,
        effectivePriceToY: priceToY,
        effectiveYTicks: yTicks,
      };
    }
    const base = intradayData.prevClose;
    let mergedMin = minPrice;
    let mergedMax = maxPrice;
    for (const ov of compareOverlays) {
      for (const pct of ov.pctValues) {
        if (pct !== null && Number.isFinite(pct)) {
          const projected = base * (1 + pct);
          if (projected < mergedMin) mergedMin = projected;
          if (projected > mergedMax) mergedMax = projected;
        }
      }
    }
    if (mergedMin === minPrice && mergedMax === maxPrice) {
      return {
        effectiveMinPrice: minPrice,
        effectiveMaxPrice: maxPrice,
        effectivePriceToY: priceToY,
        effectiveYTicks: yTicks,
      };
    }
    const pad = Math.max((mergedMax - mergedMin) * 0.06, base * 0.002);
    const nextMin = mergedMin < minPrice ? mergedMin - pad : minPrice;
    const nextMax = mergedMax > maxPrice ? mergedMax + pad : maxPrice;
    const mappers = createPriceAxisMappers(nextMin, nextMax, "linear");
    return {
      effectiveMinPrice: nextMin,
      effectiveMaxPrice: nextMax,
      effectivePriceToY: mappers.priceToY,
      effectiveYTicks: mappers.buildTicks(yTicks.length, decimals),
    };
  })();

  return (
    <svg
      viewBox={`0 0 ${svgW} ${currentSvgH}`}
      className={cn(
        "h-auto w-full overflow-visible",
        isPanning ? "cursor-grabbing" : isMeasureMode ? "cursor-col-resize" : "cursor-crosshair",
      )}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      onMouseLeave={onMouseLeave}
    >
      <defs>
        <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={intradayLineColor} stopOpacity="0.18" />
          <stop offset="100%" stopColor={intradayLineColor} stopOpacity="0" />
        </linearGradient>
        <clipPath id={priceClipId}>
          <rect x={padL - 2} y={priceTop} width={plotW + 4} height={priceH} />
        </clipPath>
      </defs>

      {isIntraday && intradayTimeline
        ? intradayTimeline.gridLines.map((g) => {
            const x = timelineSlotToX(g.slot);
            return (
              <line
                key={`vx_slot_${g.slot}`}
                x1={x}
                y1={priceTop}
                x2={x}
                y2={priceBottom}
                stroke={chartTheme.splitLineColor}
                strokeWidth={g.emphasis ? "1.2" : "1"}
                strokeDasharray="3 4"
                opacity={g.emphasis ? "0.95" : "0.7"}
              />
            );
          })
        : xTickIndices.map((idx) => (
            <line
              key={`vx_${idx}`}
              x1={idxToX(idx)}
              y1={priceTop}
              x2={idxToX(idx)}
              y2={priceBottom}
              stroke={chartTheme.splitLineColor}
              strokeWidth="1"
              strokeDasharray="3 4"
              opacity="0.7"
            />
          ))}

      {effectiveYTicks.map((tick) => {
        const tickPrice = Number(tick.label);
        const pctLabel =
          isIntradayCompare &&
          intradayData &&
          intradayData.prevClose > 0 &&
          Number.isFinite(tickPrice)
            ? (() => {
                const pct = ((tickPrice - intradayData.prevClose) / intradayData.prevClose) * 100;
                return `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`;
              })()
            : null;
        return (
          <g key={`${tick.y}_${tick.label}`}>
            <line
              x1={padL}
              y1={tick.y}
              x2={padL + plotW}
              y2={tick.y}
              stroke={chartTheme.splitLineColor}
              strokeWidth="1"
              strokeDasharray="3 4"
            />
            {isIntradayCompare ? (
              <>
                <text
                  x={padL + 4}
                  y={Math.max(priceTop + 10, tick.y - 3)}
                  fill={chartTheme.textMuted}
                  fontSize="10"
                  opacity="0.85"
                  fontFamily={chartTheme.monoFontFamily}
                >
                  {tick.label}
                </text>
                {pctLabel ? (
                  <text
                    x={padL + plotW + 8}
                    y={tick.y + 4}
                    fill={chartTheme.textMuted}
                    fontSize={effectiveYTicks.length >= 8 ? "10" : "11"}
                    fontFamily={chartTheme.monoFontFamily}
                  >
                    {pctLabel}
                  </text>
                ) : null}
              </>
            ) : !isKlineCompare ? (
              <text
                x={padL + plotW + 8}
                y={tick.y + 4}
                fill={chartTheme.textMuted}
                fontSize={effectiveYTicks.length >= 8 ? "10" : "11"}
                fontFamily={chartTheme.monoFontFamily}
              >
                {tick.label}
              </text>
            ) : null}
          </g>
        );
      })}

      {!isKlineCompare ? (
        <ChartTargetRulersOverlay
          buyTargetNum={buyTargetNum}
          sellTargetNum={sellTargetNum}
          minPrice={effectiveMinPrice}
          maxPrice={effectiveMaxPrice}
          decimals={decimals}
          monoFontFamily={chartTheme.monoFontFamily}
          priceToY={effectivePriceToY}
        />
      ) : null}

      {isIntraday && intradayData && intradayBars.length >= 1 ? (
        <>
          <g clipPath={`url(#${priceClipId})`}>
            <line
              x1={padL}
              y1={effectivePriceToY(intradayData.prevClose)}
              x2={padL + plotW}
              y2={effectivePriceToY(intradayData.prevClose)}
              stroke={chartTheme.textMuted}
              strokeWidth="1"
              strokeDasharray="2 3"
              opacity="0.7"
            />
            {intradayBars.length >= 2
              ? (() => {
                  const linePath = intradayBars
                    .map(
                      (b, idx) =>
                        `${idx === 0 ? "M" : "L"}${idxToX(idx).toFixed(1)},${effectivePriceToY(b.close).toFixed(1)}`,
                    )
                    .join(" ");
                  const areaPath = `${linePath} L${idxToX(intradayBars.length - 1).toFixed(1)},${priceBottom} L${idxToX(0).toFixed(1)},${priceBottom} Z`;
                  return (
                    <>
                      <path d={areaPath} fill={`url(#${areaGradId})`} />
                      <path
                        d={linePath}
                        fill="none"
                        stroke={intradayLineColor}
                        strokeWidth="1.8"
                        strokeLinejoin="round"
                      />
                    </>
                  );
                })()
              : null}
            {!isIndex && intradayBars.length >= 2 ? (
              <path
                d={intradayBars
                  .map((b, idx) =>
                    b.avg_price !== null
                      ? `${idx === 0 ? "M" : "L"}${idxToX(idx).toFixed(1)},${effectivePriceToY(b.avg_price).toFixed(1)}`
                      : "",
                  )
                  .join(" ")}
                fill="none"
                stroke={avgYellowColor}
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            ) : null}
            {intradayTimeline?.hasTrailingSpace || intradayBars.length === 1
              ? (() => {
                  const lastIdx = intradayBars.length - 1;
                  const lastBar = intradayBars[lastIdx];
                  const lx = idxToX(lastIdx);
                  const ly = effectivePriceToY(lastBar.close);
                  return (
                    <>
                      <circle cx={lx} cy={ly} r={5.5} fill={intradayLineColor} fillOpacity="0.22" />
                      <circle
                        cx={lx}
                        cy={ly}
                        r={2.8}
                        fill={intradayLineColor}
                        stroke={chartTheme.mode === "dark" ? "#0b0b0d" : "#ffffff"}
                        strokeWidth="1.2"
                      />
                    </>
                  );
                })()
              : null}
          </g>
          {showVolume
            ? intradayBars.map((b, idx) => {
                const x = idxToX(idx);
                const barW = intradayTimeline
                  ? Math.max(1.2, Math.min(6, (plotW / intradayTimeline.totalSlots) * 0.68))
                  : Math.max(1.5, (plotW / barsCount) * 0.65);
                const h = (b.volume / Math.max(1, maxVol)) * volH;
                const globalIdx = windowStartIdx + idx;
                const prev =
                  globalIdx === 0 ? intradayData.prevClose : intradayData.bars[globalIdx - 1].close;
                const fill = b.close >= prev ? chartTheme.upColor : chartTheme.downColor;
                return (
                  <rect
                    key={b.bar_time}
                    x={x - barW / 2}
                    y={volBottom - h}
                    width={barW}
                    height={Math.max(1, h)}
                    fill={fill}
                    fillOpacity="0.65"
                  />
                );
              })
            : null}
        </>
      ) : null}

      {!isIntraday && klineBars.length > 0 ? (
        <>
          {!isKlineCompare ? (
            <g clipPath={`url(#${priceClipId})`}>
              {showCyqOverlay && cyqResult ? (
                <CyqSvgOverlay
                  chartTheme={chartTheme}
                  cyq={cyqResult}
                  decimals={decimals}
                  priceToY={priceToY}
                />
              ) : null}
              {klineBars.map((bar, idx) => {
                const x = idxToX(idx);
                const candleW = Math.max(1.5, Math.min(36, (plotW / barsCount) * 0.68));
                const color = bar.close >= bar.open ? chartTheme.upColor : chartTheme.downColor;
                const yOpen = priceToY(bar.open);
                const yClose = priceToY(bar.close);
                return (
                  <g key={`${bar.trade_date}_${idx}`}>
                    <line
                      x1={x}
                      y1={priceToY(bar.high)}
                      x2={x}
                      y2={priceToY(bar.low)}
                      stroke={color}
                      strokeWidth="1.1"
                    />
                    <rect
                      x={x - candleW / 2}
                      y={Math.min(yOpen, yClose)}
                      width={candleW}
                      height={Math.max(1.5, Math.abs(yClose - yOpen))}
                      rx={1}
                      fill={color}
                    />
                  </g>
                );
              })}
            </g>
          ) : null}

          {showVolume ? (
            <>
              {klineBars.map((bar, idx) => {
                const x = idxToX(idx);
                const candleW = Math.max(1.5, Math.min(36, (plotW / barsCount) * 0.68));
                const color = bar.close >= bar.open ? chartTheme.upColor : chartTheme.downColor;
                const volBarH = (bar.volume / Math.max(1, maxVol)) * volH;
                return (
                  <rect
                    key={`vol_${bar.trade_date}_${idx}`}
                    x={x - candleW / 2}
                    y={volBottom - volBarH}
                    width={candleW}
                    height={Math.max(1, volBarH)}
                    rx={0.5}
                    fill={color}
                    fillOpacity="0.58"
                  />
                );
              })}
              <path
                d={buildVolPath(volMa5, idxToX, maxVol, volBottom, volH)}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="1.15"
              />
              <path
                d={buildVolPath(volMa10, idxToX, maxVol, volBottom, volH)}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.15"
              />
            </>
          ) : null}
        </>
      ) : null}

      <ChartExtraOverlays
        chartTheme={chartTheme}
        priceClipId={priceClipId}
        decimals={decimals}
        isIntraday={isIntraday}
        intradayPrevClose={intradayData?.prevClose ?? null}
        minPrice={effectiveMinPrice}
        maxPrice={effectiveMaxPrice}
        priceToY={effectivePriceToY}
        idxToX={idxToX}
        bollUpper={bollUpper}
        bollMid={bollMid}
        bollLower={bollLower}
        showBoll={showBoll}
        maLines={maLines}
        priceLevels={priceLevels}
        hiddenLevelIds={hiddenLevelIds}
        pinnedBarIdx={pinnedBarIdx}
        measureRange={measureRange}
        onStartResizeMeasureEdge={onStartResizeMeasureEdge}
        compareOverlays={compareOverlays}
        mainComparePct={mainComparePct}
      />

      {showVolume ? (
        <>
          <text
            x={padL}
            y={volTop - 5}
            fill={chartTheme.textMuted}
            fontSize="10"
            fontFamily={chartTheme.fontFamily}
          >
            成交量 · MA5(蓝) MA10(橙)
          </text>
          <text
            x={padL + plotW + 8}
            y={volTop + 8}
            fill={chartTheme.textMuted}
            fontSize="10"
            fontFamily={chartTheme.monoFontFamily}
          >
            {formatCompactVol(maxVol)}
          </text>
        </>
      ) : null}

      {isIntraday && intradayTimeline
        ? intradayTimeline.axisTicks.map((tick) => (
            <text
              key={`xt_slot_${tick.slot}`}
              x={timelineSlotToX(tick.slot)}
              y={currentSvgH - 8}
              textAnchor={tick.anchor}
              fill={chartTheme.textMuted}
              fontSize="11"
              fontFamily={chartTheme.monoFontFamily}
            >
              {tick.label}
            </text>
          ))
        : xTickIndices.map((idx) => {
            const label = isIntraday
              ? (intradayBars[idx]?.bar_time.slice(mode === "intraday_1d" ? 11 : 5) ?? "")
              : (klineBars[idx]?.trade_date ?? "");
            const anchor = idx === 0 ? "start" : idx === barsCount - 1 ? "end" : "middle";
            return (
              <text
                key={idx}
                x={idxToX(idx)}
                y={currentSvgH - 8}
                textAnchor={anchor}
                fill={chartTheme.textMuted}
                fontSize={xTickIndices.length >= 8 ? "10" : "11"}
                fontFamily={chartTheme.monoFontFamily}
              >
                {label}
              </text>
            );
          })}

      {!isPanning && !isKlineCompare && hoverIdx !== null && barsCount > 0 ? (
        <ChartCrosshairOverlay
          chartTheme={chartTheme}
          priceClipId={priceClipId}
          isIntraday={isIntraday}
          intradayLineColor={intradayLineColor}
          decimals={decimals}
          barsCount={barsCount}
          activeIdx={activeIdx}
          intradayBars={intradayBars}
          klineBars={klineBars}
          rawCursorPrice={rawCursorPrice}
          klineCursorInspection={klineCursorInspection}
          priceToY={effectivePriceToY}
          idxToX={idxToX}
        />
      ) : null}

      {!isIntraday && !isKlineCompare && showTradeMarkers && tradeMarkersMap.size > 0 ? (
        <ChartTradeMarkersOverlay
          klineBars={klineBars}
          tradeMarkersMap={tradeMarkersMap}
          selectedBarDate={selectedTradeBarDate}
          priceToY={priceToY}
          idxToX={idxToX}
          onSelectGroup={onSelectTradeGroup}
        />
      ) : null}
    </svg>
  );
}
