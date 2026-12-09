"use client";

import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import type { IntradayBar, KlineBar } from "../../mock-data";
import { CHART_GEOMETRY, type KlineCursorInspection } from "./types";

interface ChartTargetRulersOverlayProps {
  buyTargetNum: number | null;
  sellTargetNum: number | null;
  minPrice: number;
  maxPrice: number;
  decimals: number;
  monoFontFamily: string;
  priceToY: (p: number) => number;
}

/**
 * 绘制买入目标价与警戒卖出价标尺（超出可视纵轴边界时贴边固定展示）。
 */
export function ChartTargetRulersOverlay({
  buyTargetNum,
  sellTargetNum,
  minPrice,
  maxPrice,
  decimals,
  monoFontFamily,
  priceToY,
}: ChartTargetRulersOverlayProps) {
  const { padL, plotW, priceTop, priceBottom } = CHART_GEOMETRY;

  return (
    <>
      {[
        { target: buyTargetNum, label: "目标买", color: "#10b981", offsetX: 6 },
        { target: sellTargetNum, label: "警戒卖", color: "#f59e0b", offsetX: 118 },
      ].map((item) => {
        if (item.target === null) return null;
        const inBounds = item.target >= minPrice && item.target <= maxPrice;
        if (inBounds) {
          const ty = priceToY(item.target);
          const badgeY = ty - priceTop < 18 ? ty + 3 : ty - 17;
          return (
            <g key={item.label}>
              <line
                x1={padL}
                y1={ty}
                x2={padL + plotW}
                y2={ty}
                stroke={item.color}
                strokeWidth="1.2"
                strokeDasharray="5 4"
              />
              <rect
                x={padL + item.offsetX}
                y={badgeY}
                width={102}
                height={15}
                rx={4}
                fill={item.color}
                fillOpacity="0.16"
              />
              <text
                x={padL + item.offsetX + 5}
                y={badgeY + 11}
                fill={item.color}
                fontSize="10"
                fontWeight="600"
                fontFamily={monoFontFamily}
              >
                {item.label} {item.target.toFixed(decimals)}
              </text>
            </g>
          );
        }
        const isAbove = item.target > maxPrice;
        const edgeY = isAbove ? priceTop + 2 : priceBottom - 17;
        return (
          <g key={item.label}>
            <rect
              x={padL + item.offsetX}
              y={edgeY}
              width={106}
              height={15}
              rx={4}
              fill={item.color}
              fillOpacity="0.16"
            />
            <text
              x={padL + item.offsetX + 5}
              y={edgeY + 11}
              fill={item.color}
              fontSize="10"
              fontWeight="600"
              fontFamily={monoFontFamily}
            >
              {isAbove ? "↑" : "↓"} {item.label} {item.target.toFixed(decimals)}
            </text>
          </g>
        );
      })}
    </>
  );
}

interface ChartCrosshairOverlayProps {
  chartTheme: ChartThemeConfig;
  priceClipId: string;
  isIntraday: boolean;
  intradayLineColor: string;
  decimals: number;
  barsCount: number;
  activeIdx: number;
  intradayBars: IntradayBar[];
  klineBars: KlineBar[];
  rawCursorPrice: number | null;
  klineCursorInspection: KlineCursorInspection | null;
  priceToY: (p: number) => number;
  idxToX: (idx: number) => number;
}

/**
 * 绘制悬停十字准星、右侧价格浮标，以及 K 线单柱高低上下界高亮带与磁吸圆点。
 */
export function ChartCrosshairOverlay({
  chartTheme,
  priceClipId,
  isIntraday,
  intradayLineColor,
  decimals,
  barsCount,
  activeIdx,
  intradayBars,
  klineBars,
  rawCursorPrice,
  klineCursorInspection,
  priceToY,
  idxToX,
}: ChartCrosshairOverlayProps) {
  const { padL, plotW, priceTop, priceBottom, volBottom } = CHART_GEOMETRY;
  const fallbackPrice = isIntraday ? intradayBars[activeIdx]?.close : klineBars[activeIdx]?.close;
  const displayPrice = klineCursorInspection
    ? klineCursorInspection.clampedPrice
    : isIntraday
      ? fallbackPrice
      : rawCursorPrice !== null
        ? rawCursorPrice
        : fallbackPrice;
  const cy =
    displayPrice !== undefined
      ? klineCursorInspection
        ? klineCursorInspection.visualCrosshairY
        : Math.max(priceTop, Math.min(priceBottom, priceToY(displayPrice)))
      : null;

  return (
    <g pointerEvents="none">
      {klineCursorInspection
        ? (() => {
            const x = idxToX(activeIdx);
            const bandW = Math.max(8, Math.min(40, (plotW / barsCount) * 0.85));
            return (
              <g clipPath={`url(#${priceClipId})`}>
                <rect
                  x={x - bandW / 2}
                  y={klineCursorInspection.yHigh}
                  width={bandW}
                  height={Math.max(2, klineCursorInspection.yLow - klineCursorInspection.yHigh)}
                  rx={2}
                  fill={chartTheme.textPrimary}
                  fillOpacity="0.08"
                />
                <line
                  x1={x - bandW / 2}
                  y1={klineCursorInspection.yHigh}
                  x2={x + bandW / 2}
                  y2={klineCursorInspection.yHigh}
                  stroke={chartTheme.textPrimary}
                  strokeOpacity="0.6"
                  strokeWidth="1.2"
                />
                <line
                  x1={x - bandW / 2}
                  y1={klineCursorInspection.yLow}
                  x2={x + bandW / 2}
                  y2={klineCursorInspection.yLow}
                  stroke={chartTheme.textPrimary}
                  strokeOpacity="0.6"
                  strokeWidth="1.2"
                />
              </g>
            );
          })()
        : null}

      <line
        x1={idxToX(activeIdx)}
        y1={priceTop}
        x2={idxToX(activeIdx)}
        y2={volBottom}
        stroke={chartTheme.textPrimary}
        strokeWidth="1"
        strokeDasharray="3 3"
        opacity="0.45"
      />
      {displayPrice !== undefined && cy !== null ? (
        <>
          <line
            x1={padL}
            y1={cy}
            x2={padL + plotW}
            y2={cy}
            stroke={chartTheme.textPrimary}
            strokeWidth="1"
            strokeDasharray="3 3"
            opacity="0.38"
          />
          {klineCursorInspection ? (
            <circle
              cx={idxToX(activeIdx)}
              cy={cy}
              r={4}
              fill={intradayLineColor}
              stroke={chartTheme.mode === "dark" ? "#0b0b0d" : "#ffffff"}
              strokeWidth="1.5"
            />
          ) : null}
          <rect
            x={padL + plotW + 4}
            y={cy - 9}
            width={64}
            height={18}
            rx={4}
            fill={chartTheme.textPrimary}
          />
          <text
            x={padL + plotW + 8}
            y={cy + 4}
            fill={chartTheme.mode === "dark" ? "#0b0b0d" : "#ffffff"}
            fontSize="10"
            fontWeight="600"
            fontFamily={chartTheme.monoFontFamily}
          >
            {displayPrice.toFixed(decimals)}
          </text>
        </>
      ) : null}
    </g>
  );
}
