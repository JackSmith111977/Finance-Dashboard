"use client";

import { RefreshCw } from "lucide-react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { ShimmerBlock } from "@/components/ui/loading-feedback";
import { cn } from "@/lib/utils";

import { formatCompactAmount, formatDecimal, formatSignedPct } from "../../format";
import type { MarketOverviewData } from "../../mock-data";

interface MarketBreadthBarProps {
  overview: MarketOverviewData;
  isLoading: boolean;
  isRefetching: boolean;
  isStale?: boolean;
  onRetry?: () => void;
}

/**
 * 大盘顶部市场温度展示条：5 档涨跌结构分布 + 涨跌停/活跃度 + 两市成交额及较昨日放缩量对比。
 */
export function MarketBreadthBar({
  overview,
  isLoading,
  isRefetching,
  isStale = false,
  onRetry,
}: MarketBreadthBarProps) {
  if (isLoading) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <div className="flex shrink-0 items-center gap-3">
          <ShimmerBlock className="h-3.5 w-11" />
          <ShimmerBlock className="h-3.5 w-10" />
          <ShimmerBlock className="h-3.5 w-11" />
        </div>
        <ShimmerBlock className="hidden h-1.5 max-w-sm flex-1 rounded-full sm:block" />
        <ShimmerBlock className="hidden h-3.5 w-32 md:block" />
      </div>
    );
  }

  const { up_count, flat_count, down_count } = overview.breadth;
  const breadthUnavailable = up_count + flat_count + down_count === 0 && isStale;
  const rawLimitUp = overview.breadth.limit_up_count ?? 0;
  const rawLimitDown = overview.breadth.limit_down_count ?? 0;
  const limitUpCount = Math.max(0, Math.min(up_count, rawLimitUp));
  const upOnlyCount = Math.max(0, up_count - limitUpCount);
  const limitDownCount = Math.max(0, Math.min(down_count, rawLimitDown));
  const downOnlyCount = Math.max(0, down_count - limitDownCount);
  const totalBreadth = Math.max(1, up_count + flat_count + down_count);

  const activityNum =
    overview.breadth.activity_pct !== null && overview.breadth.activity_pct !== undefined
      ? Number(overview.breadth.activity_pct)
      : null;

  const deltaNum =
    overview.amount_delta !== null && overview.amount_delta !== undefined
      ? Number(overview.amount_delta)
      : null;
  const deltaPctNum =
    overview.amount_delta_pct !== null && overview.amount_delta_pct !== undefined
      ? Number(overview.amount_delta_pct)
      : null;
  const hasDelta = deltaNum !== null && Number.isFinite(deltaNum);
  const isExpanding = hasDelta && deltaNum >= 0;

  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-150 lg:gap-4",
        isRefetching && "opacity-75",
      )}
    >
      {/* 涨平跌与涨跌停统计 */}
      {breadthUnavailable ? (
        <div className="flex shrink-0 items-center gap-2 text-xs text-[var(--text-muted)]">
          <span>全市场涨平跌暂不可用</span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <RefreshCw className={cn("h-3 w-3", isRefetching && "animate-spin")} />
              <span>重试</span>
            </button>
          ) : null}
          <GlossaryTip termKey="market_breadth" size="xs" className="ml-0" />
        </div>
      ) : (
        <div className="num-tabular flex shrink-0 items-center gap-2 text-xs lg:gap-2.5">
          <span className="font-medium text-[var(--up)]">涨 {up_count}</span>
          <span className="text-[var(--flat)]">平 {flat_count}</span>
          <span className="font-medium text-[var(--down)]">跌 {down_count}</span>

          {rawLimitUp > 0 || rawLimitDown > 0 ? (
            <span className="hidden items-center gap-1 text-[10px] sm:inline-flex">
              <span
                className="rounded bg-rose-600/15 px-1.5 py-0.5 font-semibold text-rose-600 dark:text-rose-400"
                title={`涨停 ${rawLimitUp} 家`}
              >
                涨停 {rawLimitUp}
              </span>
              <span
                className="rounded bg-emerald-700/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-400"
                title={`跌停 ${rawLimitDown} 家`}
              >
                跌停 {rawLimitDown}
              </span>
            </span>
          ) : null}

          {activityNum !== null && Number.isFinite(activityNum) ? (
            <span
              className="hidden rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] xl:inline-flex"
              title="全市场赚钱效应/活跃度（上涨占比）"
            >
              活跃 {formatDecimal(activityNum * 100, 1)}%
            </span>
          ) : null}

          <GlossaryTip termKey="market_breadth" size="xs" className="ml-0" />
        </div>
      )}

      {/* 5 档结构分布条 */}
      {!breadthUnavailable ? (
        <div className="hidden h-2 max-w-xs flex-1 overflow-hidden rounded-full bg-[var(--surface-muted)] sm:flex">
          {limitUpCount > 0 ? (
            <div
              style={{ width: `${(limitUpCount / totalBreadth) * 100}%` }}
              className="bg-rose-600"
              title={`涨停 ${limitUpCount} 家 (${((limitUpCount / totalBreadth) * 100).toFixed(1)}%)`}
            />
          ) : null}
          <div
            style={{ width: `${(upOnlyCount / totalBreadth) * 100}%` }}
            className="bg-[var(--up)]"
            title={`上涨（不含涨停）${upOnlyCount} 家 (${((upOnlyCount / totalBreadth) * 100).toFixed(1)}%)`}
          />
          <div
            style={{ width: `${(flat_count / totalBreadth) * 100}%` }}
            className="bg-[var(--flat)]/40"
            title={`平盘 ${flat_count} 家 (${((flat_count / totalBreadth) * 100).toFixed(1)}%)`}
          />
          <div
            style={{ width: `${(downOnlyCount / totalBreadth) * 100}%` }}
            className="bg-[var(--down)]"
            title={`下跌（不含跌停）${downOnlyCount} 家 (${((downOnlyCount / totalBreadth) * 100).toFixed(1)}%)`}
          />
          {limitDownCount > 0 ? (
            <div
              style={{ width: `${(limitDownCount / totalBreadth) * 100}%` }}
              className="bg-emerald-700"
              title={`跌停 ${limitDownCount} 家 (${((limitDownCount / totalBreadth) * 100).toFixed(1)}%)`}
            />
          ) : null}
        </div>
      ) : null}

      {/* 两市成交额与较昨日放缩量 */}
      <div className="hidden shrink-0 items-center gap-1.5 text-xs md:flex">
        <span className="text-[var(--text-muted)]">两市成交</span>
        <span className="num-tabular font-semibold text-[var(--text-primary)]">
          {formatCompactAmount(overview.total_amount)}
        </span>
        {hasDelta ? (
          <span
            className={cn(
              "num-tabular inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium",
              isExpanding
                ? "bg-[var(--up-soft)] text-[var(--up)]"
                : "bg-[var(--down-soft)] text-[var(--down)]",
            )}
            title={
              overview.prev_total_amount
                ? `昨日两市成交 ${formatCompactAmount(overview.prev_total_amount)}`
                : undefined
            }
          >
            {isExpanding ? "放量 +" : "缩量 -"}
            {formatCompactAmount(Math.abs(deltaNum))}
            {deltaPctNum !== null && Number.isFinite(deltaPctNum)
              ? ` (${formatSignedPct(deltaPctNum, true, 1)})`
              : ""}
          </span>
        ) : null}
      </div>
    </div>
  );
}
