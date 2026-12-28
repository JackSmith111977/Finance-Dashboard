"use client";

import { Info } from "lucide-react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { cn } from "@/lib/utils";

import type { FinancialGlossaryKey } from "../glossary";
import type { InsightResult } from "../insights";

const DOT_COLOR: Record<InsightResult["tone"], string> = {
  positive: "bg-emerald-500",
  neutral: "bg-sky-500",
  warn: "bg-amber-500",
  danger: "bg-rose-500",
};

/**
 * 全站统一低饱和度「客观事实摘要条」（Studio Minimal 克制配色）。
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
        <Info className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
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
 * 财务指标口径公式悬浮提示（统一代理至全站 Portal 百科组件 GlossaryTip）。
 */
export function MetricHelpTip({ metricKey }: { metricKey: FinancialGlossaryKey }) {
  return <GlossaryTip termKey={metricKey} size="sm" />;
}

/**
 * 五维客观指标小方格（统一 tabular-nums、公式提示与自身历史参照副文）。
 */
export function ObjectiveKpiTile({
  label,
  value,
  sub,
  metricKey,
}: {
  label: string;
  value: string;
  sub?: string | null;
  metricKey?: FinancialGlossaryKey;
}) {
  return (
    <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-3 py-2.5">
      <div className="flex items-center text-[11px] text-[var(--text-muted)]">
        <span className="truncate">{label}</span>
        {metricKey ? <MetricHelpTip metricKey={metricKey} /> : null}
      </div>
      <div className="num-tabular mt-0.5 text-base font-semibold text-[var(--text-primary)]">
        {value}
      </div>
      {sub ? (
        <div className="num-tabular mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
          {sub}
        </div>
      ) : null}
    </div>
  );
}
