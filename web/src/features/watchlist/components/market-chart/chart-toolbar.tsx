"use client";

import { GitCompareArrows, Ruler } from "lucide-react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import type { AdjustMode, ChartMode, ScaleMode } from "./types";

const CHART_MODE_OPTIONS: SegmentedOption<ChartMode>[] = [
  { value: "intraday_1d", label: "分时" },
  { value: "intraday_5d", label: "5日" },
  { value: "15m", label: "15分" },
  { value: "30m", label: "30分" },
  { value: "60m", label: "60分" },
  { value: "1D", label: "日K" },
  { value: "1W", label: "周K" },
  { value: "1M", label: "月K" },
];

const ADJUST_OPTIONS: SegmentedOption<AdjustMode>[] = [
  { value: "qfq", label: "前复权" },
  { value: "hfq", label: "后复权" },
  { value: "none", label: "不复权" },
];

interface ChartToolbarProps {
  mode: ChartMode;
  adjust: AdjustMode;
  scaleMode: ScaleMode;
  isIntraday: boolean;
  isMinuteKline: boolean;
  isIndex: boolean;
  tradesCount: number;
  showTradeMarkers: boolean;
  isMeasureMode: boolean;
  compareCount: number;
  isViewModified: boolean;
  onChangeMode: (next: ChartMode) => void;
  onChangeAdjust: (next: AdjustMode) => void;
  onToggleScaleMode: () => void;
  onToggleTradeMarkers: () => void;
  onToggleMeasureMode: () => void;
  onToggleComparePanel: () => void;
  onResetViewport: () => void;
}

/**
 * 标的行情图表顶部精简工具栏（周期、复权、坐标模式、区间统计、对比叠加与买卖点）。
 */
export function ChartToolbar({
  mode,
  adjust,
  scaleMode,
  isIntraday,
  isMinuteKline,
  isIndex,
  tradesCount,
  showTradeMarkers,
  isMeasureMode,
  compareCount,
  isViewModified,
  onChangeMode,
  onChangeAdjust,
  onToggleScaleMode,
  onToggleTradeMarkers,
  onToggleMeasureMode,
  onToggleComparePanel,
  onResetViewport,
}: ChartToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--hairline)] pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          size="sm"
          options={CHART_MODE_OPTIONS}
          value={mode}
          onChange={onChangeMode}
        />
        {!isIntraday && !isMinuteKline && !isIndex ? (
          <div className="inline-flex items-center">
            <SegmentedControl
              size="sm"
              options={ADJUST_OPTIONS}
              value={adjust}
              onChange={onChangeAdjust}
            />
            <GlossaryTip termKey="adjust_mode" size="xs" />
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {!isMinuteKline ? (
          <button
            type="button"
            onClick={onToggleComparePanel}
            title="叠加宽基、行业板块、同行股或避险对冲 ETF 对比相对强弱"
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
              compareCount > 0
                ? "border-violet-500/50 bg-violet-500/15 text-violet-700 dark:text-violet-300"
                : "border-[var(--hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            <GitCompareArrows className="h-3 w-3" />
            <span>对比{compareCount > 0 ? ` (${compareCount})` : ""}</span>
          </button>
        ) : null}

        {!isIntraday ? (
          <>
            <div className="inline-flex items-center">
              <button
                type="button"
                onClick={onToggleScaleMode}
                title="切换线性 / 对数价格坐标轴"
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  scaleMode === "log"
                    ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                    : "border-[var(--hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                {scaleMode === "log" ? "对数坐标" : "线性坐标"}
              </button>
              <GlossaryTip termKey="log_scale" size="xs" />
            </div>

            <button
              type="button"
              onClick={onToggleMeasureMode}
              title="区间统计（也可按住 Shift + 左键拖拽快捷拉框）"
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                isMeasureMode
                  ? "border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300"
                  : "border-[var(--hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              <Ruler className="h-3 w-3" />
              <span>区间统计</span>
            </button>

            {!isIndex && !isMinuteKline ? (
              <button
                type="button"
                onClick={onToggleTradeMarkers}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  showTradeMarkers
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-[var(--hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                买卖点 ({tradesCount})
              </button>
            ) : null}
          </>
        ) : (
          <span className="hidden text-[11px] text-[var(--text-muted)] xl:inline">
            {isIndex ? "指数分时 · 无均价黄线" : "白/蓝线现价 · 黄线 VWAP 均价 · 虚线昨收"}
          </span>
        )}

        {isViewModified ? (
          <button
            type="button"
            onClick={onResetViewport}
            className="rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
          >
            复位
          </button>
        ) : null}
      </div>
    </div>
  );
}
