"use client";

import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import type { PriceLevelItem } from "../../mock-data";
import { CHART_GEOMETRY, type CompareOverlayItem } from "./types";

function buildLinePath(
  values: Array<number | null>,
  idxToX: (idx: number) => number,
  valToY: (v: number) => number,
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
      return `${cmd}${idxToX(idx).toFixed(1)},${valToY(val).toFixed(1)}`;
    })
    .filter(Boolean)
    .join(" ");
}

interface ChartExtraOverlaysProps {
  chartTheme: ChartThemeConfig;
  priceClipId: string;
  decimals: number;
  isIntraday?: boolean;
  intradayPrevClose?: number | null;
  minPrice: number;
  maxPrice: number;
  priceToY: (p: number) => number;
  idxToX: (idx: number) => number;
  bollUpper: Array<number | null>;
  bollMid: Array<number | null>;
  bollLower: Array<number | null>;
  showBoll: boolean;
  maLines: Array<{ id: string; visible: boolean; data: Array<number | null>; color: string }>;
  priceLevels: PriceLevelItem[];
  hiddenLevelIds: Set<string>;
  pinnedBarIdx?: number | null;
  measureRange: { startIdx: number; endIdx: number } | null;
  onStartResizeMeasureEdge?: (edge: "start" | "end", event: React.MouseEvent<SVGGElement>) => void;
  compareOverlays: CompareOverlayItem[];
  mainComparePct: Array<number | null> | null;
}

/**
 * 渲染主图扩展叠加层：布林带通道、扩展均线、自定义水平参考线、区间统计高亮区与标的对比曲线。
 */
export function ChartExtraOverlays({
  chartTheme,
  priceClipId,
  decimals,
  isIntraday = false,
  intradayPrevClose = null,
  minPrice,
  maxPrice,
  priceToY,
  idxToX,
  bollUpper,
  bollMid,
  bollLower,
  showBoll,
  maLines,
  priceLevels,
  hiddenLevelIds,
  pinnedBarIdx = null,
  measureRange,
  onStartResizeMeasureEdge,
  compareOverlays,
  mainComparePct,
}: ChartExtraOverlaysProps) {
  const { padL, plotW, priceTop, priceBottom, priceH } = CHART_GEOMETRY;
  const isCompareMode = compareOverlays.length > 0 && mainComparePct !== null;
  const isKlineCompare = isCompareMode && !isIntraday;
  const isIntradayCompare =
    isCompareMode && isIntraday && intradayPrevClose !== null && intradayPrevClose > 0;

  const compareYMapper = (() => {
    if (!isKlineCompare || !mainComparePct) return null;
    const allVals: number[] = [];
    for (const v of mainComparePct) if (v !== null && Number.isFinite(v)) allVals.push(v);
    for (const s of compareOverlays) {
      for (const v of s.pctValues) if (v !== null && Number.isFinite(v)) allVals.push(v);
    }
    const minV = allVals.length ? Math.min(0, ...allVals) : -0.05;
    const maxV = allVals.length ? Math.max(0, ...allVals) : 0.05;
    const pad = Math.max((maxV - minV) * 0.12, 0.01);
    const lo = minV - pad;
    const hi = maxV + pad;
    const span = Math.max(hi - lo, 1e-6);
    const toY = (v: number) => priceTop + (1 - (v - lo) / span) * priceH;
    const ticks = Array.from({ length: 5 }, (_, i) => {
      const t = i / 4;
      const val = hi - t * span;
      return {
        y: priceTop + t * priceH,
        label: `${val >= 0 ? "+" : ""}${(val * 100).toFixed(1)}%`,
      };
    });
    return { toY, ticks };
  })();

  return (
    <>
      {!isKlineCompare ? (
        <g clipPath={`url(#${priceClipId})`}>
          {showBoll && bollUpper.length > 0 ? (
            <>
              <path
                d={buildLinePath(bollUpper, idxToX, priceToY)}
                fill="none"
                stroke="#06b6d4"
                strokeWidth="1.15"
                strokeDasharray="3 2"
              />
              <path
                d={buildLinePath(bollMid, idxToX, priceToY)}
                fill="none"
                stroke="#0ea5e9"
                strokeWidth="1.2"
              />
              <path
                d={buildLinePath(bollLower, idxToX, priceToY)}
                fill="none"
                stroke="#06b6d4"
                strokeWidth="1.15"
                strokeDasharray="3 2"
              />
            </>
          ) : null}

          {maLines.map((ma) => {
            if (!ma.visible) return null;
            const d = buildLinePath(ma.data, idxToX, priceToY);
            return d ? (
              <path
                key={ma.id}
                d={d}
                fill="none"
                stroke={ma.color}
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
            ) : null;
          })}
        </g>
      ) : null}

      {!isKlineCompare
        ? priceLevels.map((lvl) => {
            if (hiddenLevelIds.has(lvl.id)) return null;
            const p = Number(lvl.price);
            if (!Number.isFinite(p) || p <= 0) return null;
            if (p < minPrice || p > maxPrice) return null;
            const ty = priceToY(p);
            const badgeY = ty - priceTop < 18 ? ty + 3 : ty - 16;
            const tagText = `${lvl.label || (lvl.kind === "SUPPORT" ? "支撑" : lvl.kind === "RESISTANCE" ? "压力" : "参考")} ${p.toFixed(decimals)}`;
            return (
              <g key={lvl.id} pointerEvents="none">
                <line
                  x1={padL}
                  y1={ty}
                  x2={padL + plotW}
                  y2={ty}
                  stroke={lvl.color}
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
                <rect
                  x={padL + plotW - 118}
                  y={badgeY}
                  width={114}
                  height={15}
                  rx={4}
                  fill={lvl.color}
                  fillOpacity="0.16"
                />
                <text
                  x={padL + plotW - 112}
                  y={badgeY + 11}
                  fill={lvl.color}
                  fontSize="10"
                  fontWeight="600"
                  fontFamily={chartTheme.monoFontFamily}
                >
                  {tagText.slice(0, 18)}
                </text>
              </g>
            );
          })
        : null}

      {isIntradayCompare && intradayPrevClose ? (
        <g clipPath={`url(#${priceClipId})`} pointerEvents="none">
          {compareOverlays.map((item) => (
            <path
              key={item.assetId}
              d={buildLinePath(item.pctValues, idxToX, (pct) =>
                priceToY(intradayPrevClose * (1 + pct)),
              )}
              fill="none"
              stroke={item.color}
              strokeWidth="1.6"
              strokeDasharray="4 3"
              strokeLinejoin="round"
            />
          ))}
        </g>
      ) : null}

      {isKlineCompare && compareYMapper && mainComparePct ? (
        <g pointerEvents="none">
          <rect
            x={padL + plotW + 2}
            y={priceTop - 8}
            width={68}
            height={priceH + 16}
            fill={chartTheme.mode === "dark" ? "#11161f" : "#ffffff"}
          />
          {compareYMapper.ticks.map((tick) => (
            <text
              key={tick.label}
              x={padL + plotW + 8}
              y={tick.y + 4}
              fill={chartTheme.textMuted}
              fontSize="10"
              fontFamily={chartTheme.monoFontFamily}
            >
              {tick.label}
            </text>
          ))}
          <line
            x1={padL}
            y1={compareYMapper.toY(0)}
            x2={padL + plotW}
            y2={compareYMapper.toY(0)}
            stroke={chartTheme.textMuted}
            strokeWidth="1"
            strokeDasharray="3 3"
            opacity="0.7"
          />
          <path
            d={buildLinePath(mainComparePct, idxToX, compareYMapper.toY)}
            fill="none"
            stroke={chartTheme.seriesColors[0] ?? "#2563eb"}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {compareOverlays.map((item) => (
            <path
              key={item.assetId}
              d={buildLinePath(item.pctValues, idxToX, compareYMapper.toY)}
              fill="none"
              stroke={item.color}
              strokeWidth="1.7"
              strokeDasharray="5 3"
              strokeLinejoin="round"
            />
          ))}
        </g>
      ) : null}

      {pinnedBarIdx !== null && !measureRange && !isKlineCompare ? (
        <g pointerEvents="none">
          {(() => {
            const px = idxToX(pinnedBarIdx);
            return (
              <>
                <line
                  x1={px}
                  y1={priceTop}
                  x2={px}
                  y2={priceBottom}
                  stroke="#10b981"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                  opacity="0.9"
                />
                <circle
                  cx={px}
                  cy={priceTop + 4}
                  r={3.5}
                  fill="#10b981"
                  stroke={chartTheme.mode === "dark" ? "#11161f" : "#ffffff"}
                  strokeWidth="1.2"
                />
              </>
            );
          })()}
        </g>
      ) : null}

      {measureRange ? (
        <g>
          {(() => {
            const leftIdx = Math.min(measureRange.startIdx, measureRange.endIdx);
            const rightIdx = Math.max(measureRange.startIdx, measureRange.endIdx);
            const x1 = idxToX(leftIdx);
            const x2 = idxToX(rightIdx);
            const rectX = Math.min(x1, x2);
            const rectW = Math.max(4, Math.abs(x2 - x1));
            const midY = (priceTop + priceBottom) / 2;
            return (
              <>
                <rect
                  x={rectX}
                  y={priceTop}
                  width={rectW}
                  height={priceBottom - priceTop}
                  fill="#3b82f6"
                  fillOpacity="0.12"
                  pointerEvents="none"
                />
                {/* 左边界可拖拽手柄 */}
                <g
                  className="cursor-ew-resize"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onStartResizeMeasureEdge?.("start", e);
                  }}
                >
                  <rect
                    x={x1 - 7}
                    y={priceTop}
                    width={14}
                    height={priceBottom - priceTop}
                    fill="transparent"
                  />
                  <line
                    x1={x1}
                    y1={priceTop}
                    x2={x1}
                    y2={priceBottom}
                    stroke="#3b82f6"
                    strokeWidth="1.6"
                  />
                  <rect x={x1 - 3} y={midY - 14} width={6} height={28} rx={3} fill="#3b82f6" />
                </g>
                {/* 右边界可拖拽手柄 */}
                <g
                  className="cursor-ew-resize"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onStartResizeMeasureEdge?.("end", e);
                  }}
                >
                  <rect
                    x={x2 - 7}
                    y={priceTop}
                    width={14}
                    height={priceBottom - priceTop}
                    fill="transparent"
                  />
                  <line
                    x1={x2}
                    y1={priceTop}
                    x2={x2}
                    y2={priceBottom}
                    stroke="#3b82f6"
                    strokeWidth="1.6"
                  />
                  <rect x={x2 - 3} y={midY - 14} width={6} height={28} rx={3} fill="#3b82f6" />
                </g>
              </>
            );
          })()}
        </g>
      ) : null}
    </>
  );
}
