"use client";

import { HelpCircle, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

import { METRIC_GLOSSARY } from "../glossary";
import type { InsightResult } from "../insights";

const DOT_COLOR: Record<InsightResult["tone"], string> = {
  positive: "bg-emerald-500",
  neutral: "bg-sky-500",
  warn: "bg-amber-500",
  danger: "bg-rose-500",
};

/**
 * 全站统一低饱和度「一句话投研结论条」（Studio Minimal 克制配色）。
 */
export function InsightBanner({
  insight,
  className,
}: {
  insight: InsightResult;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-3 py-2 text-xs",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2 text-[var(--text-secondary)]">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT_COLOR[insight.tone])} />
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
        <span className="leading-snug">{insight.summary}</span>
      </div>
      {insight.tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {insight.tags.map((tag) => (
            <span
              key={tag}
              className="num-tabular rounded-[var(--radius-xs)] border border-[var(--hairline)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {tag}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 财务指标口径与阈值悬浮提示（纯 CSS hover/focus 展开，零外部弹窗依赖）。
 */
export function MetricHelpTip({ metricKey }: { metricKey: keyof typeof METRIC_GLOSSARY }) {
  const entry = METRIC_GLOSSARY[metricKey];
  if (!entry) return null;

  return (
    <span className="group relative inline-flex items-center align-middle">
      <button
        type="button"
        aria-label={`查看 ${entry.title} 口径说明`}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] focus:outline-none"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 hidden w-64 -translate-x-1/2 rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-elevated)] p-3 text-left text-[11px] leading-relaxed text-[var(--text-secondary)] shadow-[var(--shadow-floating)] group-focus-within:block group-hover:block"
      >
        <span className="block font-semibold text-[var(--text-primary)]">{entry.title}</span>
        <span className="mt-1 block text-[var(--text-muted)]">公式：{entry.formula}</span>
        <span className="mt-0.5 block font-medium text-sky-600 dark:text-sky-400">
          参考：{entry.benchmark}
        </span>
        <span className="mt-1 block">{entry.meaning}</span>
      </span>
    </span>
  );
}
