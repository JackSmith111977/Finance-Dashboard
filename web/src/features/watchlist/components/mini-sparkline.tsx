"use client";

import { useId } from "react";

import { useChartTheme } from "@/lib/charts/use-chart-theme";

interface MiniSparklineProps {
  values: number[];
  prevClose: number;
  isPositive: boolean;
  totalSlots?: number;
  className?: string;
}

/**
 * 大盘宽基指数卡片内嵌极简迷你分时线。
 *
 * 自动绑定 useChartTheme() 的涨跌语义色与刻度线色；支持传入全天槽位数以在盘中右侧自然留白。
 */
export function MiniSparkline({
  values,
  prevClose,
  isPositive,
  totalSlots,
  className,
}: MiniSparklineProps) {
  const chartTheme = useChartTheme();
  const gradId = useId();

  if (values.length < 2) return null;

  const w = 132;
  const h = 38;
  const padY = 4;
  const all = [...values, prevClose];
  const minVal = Math.min(...all);
  const maxVal = Math.max(...all);
  const span = Math.max(maxVal - minVal, 1e-6);

  const effectiveSlots = totalSlots && totalSlots > values.length ? totalSlots : values.length;
  const mapX = (idx: number) => (idx / Math.max(1, effectiveSlots - 1)) * w;
  const mapY = (val: number) => h - padY - ((val - minVal) / span) * (h - padY * 2);

  const linePath = values
    .map((v, idx) => `${idx === 0 ? "M" : "L"}${mapX(idx).toFixed(1)},${mapY(v).toFixed(1)}`)
    .join(" ");
  const lastX = mapX(values.length - 1);
  const lastY = mapY(values[values.length - 1]);
  const areaPath = `${linePath} L${lastX.toFixed(1)},${h} L0,${h} Z`;
  const baselineY = mapY(prevClose);
  const strokeColor = isPositive ? chartTheme.upColor : chartTheme.downColor;
  const showTrailingDot = Boolean(totalSlots && values.length < effectiveSlots);

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={className ?? "h-9 w-full overflow-visible"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line
        x1={0}
        y1={baselineY}
        x2={w}
        y2={baselineY}
        stroke={chartTheme.axisLineColor}
        strokeWidth="1"
        strokeDasharray="2 3"
      />
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {showTrailingDot ? <circle cx={lastX} cy={lastY} r={1.7} fill={strokeColor} /> : null}
    </svg>
  );
}
