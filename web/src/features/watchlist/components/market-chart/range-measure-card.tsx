"use client";

import { X } from "lucide-react";

import { formatCompactAmount, formatSignedPct, getDeltaTextClass } from "../../format";
import type { RangeMeasureStats } from "./technical-indicators";

interface RangeMeasureCardProps {
  stats: RangeMeasureStats;
  decimals: number;
  onClear?: () => void;
}

/**
 * K 线区间统计（测距）卡片，嵌入统一鼠标右侧浮卡容器展示。
 */
export function RangeMeasureCard({ stats, decimals, onClear }: RangeMeasureCardProps) {
  return (
    <div
      style={{ boxShadow: "var(--shadow-floating)" }}
      className="w-full rounded-xl border border-blue-500/35 bg-[var(--surface-elevated)]/96 p-3 text-[11px] backdrop-blur-md"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] pb-1.5">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-[var(--text-primary)]">区间统计</span>
          <span className="rounded-full bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
            {stats.tradingBars} 根K线
          </span>
        </div>
        {onClear ? (
          <button
            type="button"
            onClick={onClear}
            title="清除区间统计 (Esc)"
            className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div className="font-mono-code mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
        <span>
          {stats.startDate} → {stats.endDate}
        </span>
        <span className="font-sans text-[9px] opacity-80">拖蓝边调区间</span>
      </div>

      <div className="num-tabular mt-1.5 flex items-baseline justify-between gap-2">
        <span className={`text-base font-semibold ${getDeltaTextClass(stats.changePct)}`}>
          {formatSignedPct(stats.changePct)}
        </span>
        <span className="text-[10px] text-[var(--text-secondary)]">
          {stats.changeAmount >= 0 ? "+" : ""}
          {stats.changeAmount.toFixed(decimals)}
        </span>
      </div>

      <div className="num-tabular mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[var(--hairline)] pt-2 text-[10px]">
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">区间最高</span>
          <strong className="text-[var(--text-primary)]">
            {stats.highPrice.toFixed(decimals)}
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">区间最低</span>
          <strong className="text-[var(--text-primary)]">{stats.lowPrice.toFixed(decimals)}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">区间振幅</span>
          <span className="text-[var(--text-secondary)]">
            {(stats.amplitudePct * 100).toFixed(2)}%
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">最大回撤</span>
          <span className="text-emerald-600 dark:text-emerald-400">
            {(stats.maxDrawdownPct * 100).toFixed(2)}%
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">
            {stats.isAdjustedVwap ? "复权均价" : "成交均价"}
          </span>
          <span className="text-[var(--text-secondary)]">
            {stats.vwap !== null ? stats.vwap.toFixed(decimals) : "--"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">累计成交额</span>
          <span className="text-[var(--text-secondary)]">
            {stats.totalAmount > 0 ? formatCompactAmount(String(stats.totalAmount)) : "--"}
          </span>
        </div>
        {stats.totalTurnoverPct !== null ? (
          <div className="col-span-2 flex justify-between">
            <span className="text-[var(--text-muted)]">累计换手率</span>
            <span className="text-[var(--text-secondary)]">
              {(stats.totalTurnoverPct * 100).toFixed(2)}%
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
