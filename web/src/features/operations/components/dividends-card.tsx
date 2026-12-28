"use client";

import { Coins, RefreshCw } from "lucide-react";
import { useMemo } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { GlossaryTip } from "@/components/ui/glossary-tip";
import {
  LoadingSpinnerRing,
  ShimmerBlock,
  SyncStatusPill,
  TopLoadingBar,
} from "@/components/ui/loading-feedback";
import { formatRatioPct, formatReportPeriodLabel, toFiniteNum } from "@/features/financials/format";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import type { DividendsResponse } from "../api/operations-api";
import { buildAnnualDividendsOption } from "./dividends-options";

interface DividendsCardProps {
  data: DividendsResponse | null;
  isEtf: boolean;
  isLiveApi: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isSyncPending: boolean;
  onSync: () => void;
}

function getEventBadge(eventType: string): { label: string; className: string } {
  switch (eventType) {
    case "CASH":
      return {
        label: "现金分红",
        className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "ETF_CASH":
      return {
        label: "ETF 派息",
        className: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
    case "MIXED":
      return {
        label: "派现送转",
        className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    case "BONUS":
      return {
        label: "送转股",
        className: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
      };
    default:
      return {
        label: eventType,
        className: "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]",
      };
  }
}

/**
 * 历年分红送配与 TTM 股息率卡片（兼容个股与场内 ETF，融合独立同步刷新与 ETF 无分红解释）。
 */
export function DividendsCard({
  data,
  isEtf,
  isLiveApi,
  isLoading,
  isFetching,
  isSyncPending,
  onSync,
}: DividendsCardProps) {
  const chartTheme = useChartTheme();
  const isSyncing = data?.freshness.sync_status === "SYNCING";
  const unitLabel = isEtf ? "元/份" : "元/股";
  const cashDecimals = isEtf ? 4 : 3;
  const annualSummary = useMemo(() => data?.annual_summary ?? [], [data?.annual_summary]);
  const events = useMemo(() => data?.events ?? [], [data?.events]);

  const option = useMemo(() => {
    if (annualSummary.length === 0) return null;
    return buildAnnualDividendsOption(annualSummary, isEtf, chartTheme);
  }, [annualSummary, chartTheme, isEtf]);

  const cumCash = toFiniteNum(data?.cumulative_cash_per_share);

  return (
    <section className="surface-card relative p-[var(--card-padding)]">
      <TopLoadingBar active={isFetching || isSyncing || isSyncPending} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--surface-muted)] text-[var(--text-primary)]">
            <Coins className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center text-sm font-semibold text-[var(--text-primary)]">
                {isEtf ? "ETF 历史现金分红与 TTM 股息率" : "历年分红送配与 TTM 股息率"}
                {isEtf ? <GlossaryTip termKey="etf_dividend_rollover" size="xs" /> : null}
              </h3>
              {data?.freshness.as_of ? (
                <span className="num-tabular rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                  最新除权：{data.freshness.as_of}
                </span>
              ) : null}
              {isSyncing ? <SyncStatusPill label="同步中" /> : null}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              按近 365 天除权派现之和 ÷ 当日收盘价计算并回填历史每日股息率
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data ? (
            <>
              <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-3 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">累计派现（{unitLabel}）</div>
                <div className="num-tabular text-sm font-semibold text-[var(--text-primary)]">
                  {cumCash !== null ? cumCash.toFixed(isEtf ? 3 : 2) : "—"}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-3 py-1.5">
                <div className="flex items-center text-[10px] text-[var(--text-muted)]">
                  <span>最新 TTM 股息率</span>
                  <GlossaryTip termKey="ttm_dividend_yield" size="xs" />
                </div>
                <div className="num-tabular text-sm font-semibold text-[var(--text-primary)]">
                  {formatRatioPct(data.latest_ttm_dividend_yield)}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-3 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">分红次数</div>
                <div className="num-tabular text-sm font-semibold text-[var(--text-primary)]">
                  {events.length} 次
                </div>
              </div>
            </>
          ) : null}
          {isLiveApi ? (
            <button
              type="button"
              disabled={isSyncPending || isSyncing}
              onClick={onSync}
              title="重新同步历史分红"
              aria-label="重新同步历史分红"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw
                className={isSyncPending || isSyncing ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}
              />
            </button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className="mt-4 space-y-3">
          <div className="flex h-52 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20">
            <LoadingSpinnerRing label="正在加载历史分红记录..." size="sm" />
          </div>
          <ShimmerBlock className="h-28 w-full rounded-xl" />
        </div>
      ) : !data || events.length === 0 ? (
        <div className="mt-4 flex h-40 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--hairline)] px-4 text-center text-xs text-[var(--text-muted)]">
          {isSyncing ? (
            <LoadingSpinnerRing
              label={isEtf ? "正在从新浪财经同步 ETF 累计分红..." : "正在从巨潮资讯同步历史分红..."}
              size="sm"
            />
          ) : isEtf ? (
            <>
              <span className="font-medium text-[var(--text-secondary)]">
                该 ETF 成立以来暂未实施现金分红
              </span>
              <span className="text-[11px]">
                多数行业/成长型 ETF 默认将成分股股息滚入基金单位净值复利再投资；宽基或红利类
                ETF（如沪深300ETF）通常按合同定期派息。
              </span>
            </>
          ) : (
            <span>暂无分红送配记录</span>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {option ? (
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20 p-3">
              <div className="mb-1 text-[11px] text-[var(--text-muted)]">
                年度除权现金派现汇总（{unitLabel}）
              </div>
              <div className="h-52 w-full">
                <EChartsCanvas option={option} />
              </div>
            </div>
          ) : null}

          <div className="max-h-80 overflow-auto rounded-xl border border-[var(--hairline)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--surface)]">
                <tr className="border-b border-[var(--hairline)] bg-[var(--surface-muted)]/40 text-[11px] font-medium text-[var(--text-muted)]">
                  {!isEtf ? <th className="px-3 py-2.5">报告期</th> : null}
                  <th className="px-3 py-2.5">除权除息日</th>
                  {!isEtf ? <th className="px-3 py-2.5">派息日</th> : null}
                  <th className="px-3 py-2.5">类型</th>
                  <th className="px-3 py-2.5 text-right">税前派现（{unitLabel}）</th>
                  {!isEtf ? <th className="px-3 py-2.5 text-right">送转（每10股）</th> : null}
                  <th className="px-3 py-2.5">方案说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {events.map((ev, idx) => {
                  const badge = getEventBadge(ev.event_type);
                  const cashVal = toFiniteNum(ev.cash_dividend_per_share);
                  const bonus = toFiniteNum(ev.bonus_share_per_10);
                  const transfer = toFiniteNum(ev.transfer_share_per_10);
                  const shareParts = [
                    bonus && bonus > 0 ? `送${bonus}` : null,
                    transfer && transfer > 0 ? `转${transfer}` : null,
                  ].filter(Boolean);
                  return (
                    <tr
                      key={`${ev.ex_dividend_date ?? "none"}-${ev.report_date ?? idx}-${ev.event_type}`}
                      className="transition-colors hover:bg-[var(--surface-muted)]/25"
                    >
                      {!isEtf ? (
                        <td className="num-tabular px-3 py-2 text-[var(--text-primary)]">
                          {formatReportPeriodLabel(ev.report_date)}
                        </td>
                      ) : null}
                      <td className="num-tabular px-3 py-2 text-[var(--text-primary)]">
                        {ev.ex_dividend_date ?? "—"}
                      </td>
                      {!isEtf ? (
                        <td className="num-tabular px-3 py-2 text-[var(--text-muted)]">
                          {ev.pay_date ?? "—"}
                        </td>
                      ) : null}
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium",
                            badge.className,
                          )}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="num-tabular px-3 py-2 text-right font-medium text-[var(--text-primary)]">
                        {cashVal !== null ? cashVal.toFixed(cashDecimals) : "—"}
                      </td>
                      {!isEtf ? (
                        <td className="num-tabular px-3 py-2 text-right text-[var(--text-muted)]">
                          {shareParts.length > 0 ? shareParts.join(" ") : "—"}
                        </td>
                      ) : null}
                      <td className="max-w-xs truncate px-3 py-2 text-[var(--text-muted)]">
                        {ev.plan_desc ?? "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
