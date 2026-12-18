"use client";

import { cn } from "@/lib/utils";

/**
 * 偿债安全垫横向对比进度条（由 financial-balance-card.tsx 拆分）。
 */
export function SafetyGaugeBar({
  title,
  leftLabel,
  rightLabel,
  ratioText,
  danger,
  fillPct,
}: {
  title: string;
  leftLabel: string;
  rightLabel: string;
  ratioText: string;
  danger: boolean;
  fillPct: number;
}) {
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--text-secondary)]">{title}</span>
        <span
          className={cn(
            "num-tabular font-semibold",
            danger ? "text-rose-500" : "text-emerald-600 dark:text-emerald-400",
          )}
        >
          {ratioText}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-amber-500/30">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            danger ? "bg-rose-500" : "bg-emerald-500",
          )}
          style={{ width: `${Math.max(6, Math.min(100, fillPct)).toFixed(1)}%` }}
        />
      </div>
      <div className="num-tabular flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span>{leftLabel}</span>
        <span>{rightLabel}</span>
      </div>
    </div>
  );
}
