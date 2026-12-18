"use client";

import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import type { CyqResult } from "./cyq-calculator";
import { CHART_GEOMETRY } from "./types";

interface CyqSvgOverlayProps {
  chartTheme: ChartThemeConfig;
  cyq: CyqResult;
  decimals: number;
  priceToY: (p: number) => number;
}

/**
 * K 线主图右侧半透明 CYQ 筹码峰与平均成本水平参考叠加层（严格位于蜡烛图下方且不拦截鼠标事件）。
 */
export function CyqSvgOverlay({ chartTheme, cyq, decimals, priceToY }: CyqSvgOverlayProps) {
  const { padL, plotW, priceTop, priceBottom } = CHART_GEOMETRY;
  const rightEdgeX = padL + plotW;
  const maxWidth = plotW * 0.24;
  const avgY = priceToY(cyq.avgCost);
  const showAvgLine = Number.isFinite(avgY) && avgY >= priceTop + 4 && avgY <= priceBottom - 4;

  return (
    <g className="pointer-events-none" aria-hidden="true">
      {cyq.bins.map((bin, idx) => {
        const y = priceToY(bin.price);
        if (!Number.isFinite(y) || y < priceTop - 4 || y > priceBottom + 4) return null;
        const w = (bin.ratio / cyq.maxBinRatio) * maxWidth;
        if (w < 1) return null;

        const nextPrice =
          idx < cyq.bins.length - 1
            ? cyq.bins[idx + 1].price
            : bin.price + (bin.price - cyq.bins[Math.max(0, idx - 1)].price);
        const h = Math.max(1.2, Math.abs(priceToY(nextPrice) - y) * 0.88);
        return (
          <rect
            key={idx}
            x={rightEdgeX - w}
            y={y - h / 2}
            width={w}
            height={h}
            fill={bin.isProfit ? chartTheme.upColor : chartTheme.downColor}
            fillOpacity={bin.isProfit ? "0.24" : "0.18"}
          />
        );
      })}

      {showAvgLine ? (
        <g>
          <line
            x1={rightEdgeX - maxWidth}
            y1={avgY}
            x2={rightEdgeX}
            y2={avgY}
            stroke="#f59e0b"
            strokeWidth="1.1"
            strokeDasharray="4 3"
            opacity="0.85"
          />
          <text
            x={rightEdgeX - 4}
            y={Math.max(priceTop + 10, avgY - 3)}
            textAnchor="end"
            fill="#f59e0b"
            fontSize="9.5"
            fontWeight="600"
            fontFamily={chartTheme.monoFontFamily}
          >
            均成本 {cyq.avgCost.toFixed(decimals)}
          </text>
        </g>
      ) : null}
    </g>
  );
}
