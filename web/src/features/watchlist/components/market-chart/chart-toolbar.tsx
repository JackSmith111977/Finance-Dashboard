"use client";

import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import type { AdjustMode, ChartMode } from "./types";

const CHART_MODE_OPTIONS: SegmentedOption<ChartMode>[] = [
  { value: "intraday_1d", label: "分时" },
  { value: "intraday_5d", label: "5日" },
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
  isIntraday: boolean;
  isIndex: boolean;
  tradesCount: number;
  showTradeMarkers: boolean;
  isViewModified: boolean;
  onChangeMode: (next: ChartMode) => void;
  onChangeAdjust: (next: AdjustMode) => void;
  onToggleTradeMarkers: () => void;
  onResetViewport: () => void;
}

/**
 * 标的行情图表顶部周期、复权口径、买卖点与视口复位工具栏。
 */
export function ChartToolbar({
  mode,
  adjust,
  isIntraday,
  isIndex,
  tradesCount,
  showTradeMarkers,
  isViewModified,
  onChangeMode,
  onChangeAdjust,
  onToggleTradeMarkers,
  onResetViewport,
}: ChartToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] pb-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <SegmentedControl
          size="sm"
          options={CHART_MODE_OPTIONS}
          value={mode}
          onChange={onChangeMode}
        />
        {!isIntraday && !isIndex ? (
          <SegmentedControl
            size="sm"
            options={ADJUST_OPTIONS}
            value={adjust}
            onChange={onChangeAdjust}
          />
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {!isIntraday ? (
          !isIndex ? (
            <>
              <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
                右键 K 线查买卖
              </span>
              <button
                type="button"
                onClick={onToggleTradeMarkers}
                className={cn(
                  "rounded-full border px-2.5 py-1 font-medium transition-colors",
                  showTradeMarkers
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-[var(--hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                买卖点 ({tradesCount})
              </button>
            </>
          ) : null
        ) : (
          <span className="text-[11px] text-[var(--text-muted)]">
            {isIndex ? "指数分时 · 无均价黄线" : "白/蓝线现价 · 黄线当日 VWAP 均价 · 虚线昨收"}
          </span>
        )}

        {isViewModified ? (
          <button
            type="button"
            onClick={onResetViewport}
            className="rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2.5 py-1 font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
          >
            复位居中
          </button>
        ) : null}
      </div>
    </div>
  );
}
