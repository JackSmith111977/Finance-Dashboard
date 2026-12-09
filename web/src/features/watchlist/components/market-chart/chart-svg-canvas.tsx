"use client";

import { useId } from "react";

import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import type { IntradayBar, KlineBar } from "../../mock-data";
import { ChartCrosshairOverlay, ChartTargetRulersOverlay } from "./chart-svg-overlays";
import { ChartTradeMarkersOverlay } from "./chart-trade-markers-overlay";
import type { CandleTradeGroup } from "./trade-markers";
import { CHART_GEOMETRY, type ChartMode, type KlineCursorInspection } from "./types";

interface ChartSvgCanvasProps {
  chartTheme: ChartThemeConfig;
  mode: ChartMode;
  isIntraday: boolean;
  isIndex: boolean;
  decimals: number;
  intradayData: { prevClose: number; bars: IntradayBar[] } | null;
  intradayBars: IntradayBar[];
  klineBars: KlineBar[];
  ma5: Array<number | null>;
  ma20: Array<number | null>;
  ma60: Array<number | null>;
  showMa5: boolean;
  showMa20: boolean;
  showMa60: boolean;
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
  klineCursorInspection: KlineCursorInspection | null;
  showTradeMarkers: boolean;
  tradeMarkersMap: Map<number, CandleTradeGroup>;
  selectedTradeBarDate: string | null;
  onSelectTradeGroup: (group: CandleTradeGroup, event: React.MouseEvent<SVGGElement>) => void;
  priceToY: (p: number) => number;
  idxToX: (idx: number) => number;
  onMouseDown: (e: React.MouseEvent<SVGSVGElement>) => void;
  onMouseMove: (e: React.MouseEvent<SVGSVGElement>) => void;
  onContextMenu?: (e: React.MouseEvent<SVGSVGElement>) => void;
  onMouseLeave: () => void;
  onDoubleClick: () => void;
}

/**
 * 标的行情交互 SVG 画布（负责网格、分时/5日折线、K 线蜡烛与均线、成交量柱）。
 */
export function ChartSvgCanvas({
  chartTheme,
  mode,
  isIntraday,
  isIndex,
  decimals,
  intradayData,
  intradayBars,
  klineBars,
  ma5,
  ma20,
  ma60,
  showMa5,
  showMa20,
  showMa60,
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
  klineCursorInspection,
  showTradeMarkers,
  tradeMarkersMap,
  selectedTradeBarDate,
  onSelectTradeGroup,
  priceToY,
  idxToX,
  onMouseDown,
  onMouseMove,
  onContextMenu,
  onMouseLeave,
  onDoubleClick,
}: ChartSvgCanvasProps) {
  const areaGradId = useId();
  const priceClipId = useId();

  const { svgW, svgH, padL, plotW, priceTop, priceBottom, priceH, volTop, volBottom, volH } =
    CHART_GEOMETRY;
  const intradayLineColor = chartTheme.seriesColors[0] ?? "#2563eb";
  const avgYellowColor = "#f59e0b";

  return (
    <svg
      viewBox={`0 0 ${svgW} ${svgH}`}
      className={cn(
        "h-auto w-full overflow-visible",
        isPanning ? "cursor-grabbing" : "cursor-crosshair",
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

      {xTickIndices.map((idx) => (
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

      {yTicks.map((tick) => (
        <g key={tick.y}>
          <line
            x1={padL}
            y1={tick.y}
            x2={padL + plotW}
            y2={tick.y}
            stroke={chartTheme.splitLineColor}
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <text
            x={padL + plotW + 8}
            y={tick.y + 4}
            fill={chartTheme.textMuted}
            fontSize={yTicks.length >= 8 ? "10" : "11"}
            fontFamily={chartTheme.monoFontFamily}
          >
            {tick.label}
          </text>
        </g>
      ))}

      <ChartTargetRulersOverlay
        buyTargetNum={buyTargetNum}
        sellTargetNum={sellTargetNum}
        minPrice={minPrice}
        maxPrice={maxPrice}
        decimals={decimals}
        monoFontFamily={chartTheme.monoFontFamily}
        priceToY={priceToY}
      />

      {isIntraday && intradayData && intradayBars.length > 1 ? (
        <>
          <g clipPath={`url(#${priceClipId})`}>
            <line
              x1={padL}
              y1={priceToY(intradayData.prevClose)}
              x2={padL + plotW}
              y2={priceToY(intradayData.prevClose)}
              stroke={chartTheme.textMuted}
              strokeWidth="1"
              strokeDasharray="2 3"
              opacity="0.7"
            />
            {(() => {
              const linePath = intradayBars
                .map(
                  (b, idx) =>
                    `${idx === 0 ? "M" : "L"}${idxToX(idx).toFixed(1)},${priceToY(b.close).toFixed(1)}`,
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
            })()}
            {!isIndex ? (
              <path
                d={intradayBars
                  .map((b, idx) =>
                    b.avg_price !== null
                      ? `${idx === 0 ? "M" : "L"}${idxToX(idx).toFixed(1)},${priceToY(b.avg_price).toFixed(1)}`
                      : "",
                  )
                  .join(" ")}
                fill="none"
                stroke={avgYellowColor}
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            ) : null}
          </g>
          {intradayBars.map((b, idx) => {
            const x = idxToX(idx);
            const barW = Math.max(1.5, (plotW / barsCount) * 0.65);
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
          })}
        </>
      ) : null}

      {!isIntraday && klineBars.length > 0 ? (
        <>
          <g clipPath={`url(#${priceClipId})`}>
            {klineBars.map((bar, idx) => {
              const x = idxToX(idx);
              const candleW = Math.max(1.5, Math.min(36, (plotW / barsCount) * 0.68));
              const color = bar.close >= bar.open ? chartTheme.upColor : chartTheme.downColor;
              const yOpen = priceToY(bar.open);
              const yClose = priceToY(bar.close);
              return (
                <g key={bar.trade_date}>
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
            {[
              { visible: showMa5, data: ma5, color: "#3b82f6" },
              { visible: showMa20, data: ma20, color: "#f59e0b" },
              { visible: showMa60, data: ma60, color: "#8b5cf6" },
            ].map((ma, maIdx) => {
              if (!ma.visible) return null;
              let started = false;
              const d = ma.data
                .map((val, idx) => {
                  if (val === null) return "";
                  const cmd = started ? "L" : "M";
                  started = true;
                  return `${cmd}${idxToX(idx).toFixed(1)},${priceToY(val).toFixed(1)}`;
                })
                .filter(Boolean)
                .join(" ");
              return d ? (
                <path
                  key={maIdx}
                  d={d}
                  fill="none"
                  stroke={ma.color}
                  strokeWidth="1.35"
                  strokeLinejoin="round"
                />
              ) : null;
            })}
          </g>
          {klineBars.map((bar, idx) => {
            const x = idxToX(idx);
            const candleW = Math.max(1.5, Math.min(36, (plotW / barsCount) * 0.68));
            const color = bar.close >= bar.open ? chartTheme.upColor : chartTheme.downColor;
            const volBarH = (bar.volume / Math.max(1, maxVol)) * volH;
            return (
              <rect
                key={`vol_${bar.trade_date}`}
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
        </>
      ) : null}

      <text
        x={padL}
        y={volTop - 5}
        fill={chartTheme.textMuted}
        fontSize="10"
        fontFamily={chartTheme.fontFamily}
      >
        成交量
      </text>

      {xTickIndices.map((idx) => {
        const label = isIntraday
          ? (intradayBars[idx]?.bar_time.slice(mode === "intraday_1d" ? 11 : 5) ?? "")
          : (klineBars[idx]?.trade_date ?? "");
        const anchor = idx === 0 ? "start" : idx === barsCount - 1 ? "end" : "middle";
        return (
          <text
            key={idx}
            x={idxToX(idx)}
            y={svgH - 8}
            textAnchor={anchor}
            fill={chartTheme.textMuted}
            fontSize={xTickIndices.length >= 8 ? "10" : "11"}
            fontFamily={chartTheme.monoFontFamily}
          >
            {label}
          </text>
        );
      })}

      {!isPanning && hoverIdx !== null && barsCount > 0 ? (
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
          priceToY={priceToY}
          idxToX={idxToX}
        />
      ) : null}

      {!isIntraday && showTradeMarkers && tradeMarkersMap.size > 0 ? (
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
