"use client";

import { PieChart, RefreshCw } from "lucide-react";
import { useMemo } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { GlossaryTip } from "@/components/ui/glossary-tip";
import {
  LoadingSpinnerRing,
  ShimmerBlock,
  SyncStatusPill,
  TopLoadingBar,
} from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import {
  formatCnAmount,
  formatRatioPct,
  formatReportPeriodLabel,
  toFiniteNum,
} from "@/features/financials/format";
import { useChartTheme } from "@/lib/charts/use-chart-theme";

import type { RevenueBreakdownResponse, RevenueCategoryType } from "../api/operations-api";
import { buildRevenueBreakdownOption } from "./revenue-breakdown-options";

interface RevenueBreakdownCardProps {
  data: RevenueBreakdownResponse | null;
  categoryType: RevenueCategoryType;
  selectedDate: string | undefined;
  isLiveApi: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isSyncPending: boolean;
  onChangeCategory: (cat: RevenueCategoryType) => void;
  onChangeDate: (date: string | undefined) => void;
  onSync: () => void;
}

const CATEGORY_OPTIONS: SegmentedOption<RevenueCategoryType>[] = [
  { value: "PRODUCT", label: "按产品" },
  { value: "INDUSTRY", label: "按行业" },
  { value: "REGION", label: "按地区" },
];

/**
 * 个股主营业务构成卡片：左栏近 6 期 100% 堆叠图，右栏当期收入/占比/成本/毛利率明细表。
 */
export function RevenueBreakdownCard({
  data,
  categoryType,
  selectedDate,
  isLiveApi,
  isLoading,
  isFetching,
  isSyncPending,
  onChangeCategory,
  onChangeDate,
  onSync,
}: RevenueBreakdownCardProps) {
  const chartTheme = useChartTheme();
  const isSyncing = data?.freshness.sync_status === "SYNCING";
  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const availableDates = useMemo(() => data?.available_dates ?? [], [data?.available_dates]);
  const historySeries = useMemo(() => data?.history_series ?? [], [data?.history_series]);

  const option = useMemo(() => {
    if (items.length === 0) return null;
    return buildRevenueBreakdownOption(historySeries, items, chartTheme);
  }, [chartTheme, historySeries, items]);

  return (
    <section className="surface-card relative p-[var(--card-padding)]">
      <TopLoadingBar active={isFetching || isSyncing || isSyncPending} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--surface-muted)] text-[var(--text-primary)]">
            <PieChart className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">主营业务构成</h3>
              {data?.selected_report_date ? (
                <span className="num-tabular rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                  水位：{data.selected_report_date}
                </span>
              ) : null}
              {!isLiveApi ? (
                <span className="rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                  演示数据
                </span>
              ) : null}
              {isSyncing ? <SyncStatusPill label="同步中" /> : null}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              按产品 / 行业 / 地区透视收入结构与分部毛利率
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            options={CATEGORY_OPTIONS}
            value={categoryType}
            onChange={(val) => {
              onChangeDate(undefined);
              onChangeCategory(val);
            }}
            size="sm"
          />
          {availableDates.length > 0 ? (
            <select
              aria-label="选择主营构成报告期"
              value={selectedDate ?? data?.selected_report_date ?? ""}
              onChange={(e) => onChangeDate(e.target.value || undefined)}
              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            >
              {availableDates.map((dt) => (
                <option key={dt} value={dt}>
                  {formatReportPeriodLabel(dt)}
                </option>
              ))}
            </select>
          ) : null}
          {isLiveApi ? (
            <button
              type="button"
              disabled={isSyncPending || isSyncing}
              onClick={onSync}
              title="重新同步主营构成"
              aria-label="重新同步主营构成"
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
        <div className="mt-4 grid gap-[var(--grid-gap)] lg:grid-cols-12">
          <div className="flex h-64 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20 lg:col-span-5">
            <LoadingSpinnerRing label="正在加载主营构成..." size="sm" />
          </div>
          <div className="space-y-2 lg:col-span-7">
            {Array.from({ length: 5 }).map((_, idx) => (
              <ShimmerBlock key={idx} className="h-9 w-full rounded-lg" />
            ))}
          </div>
        </div>
      ) : !data || items.length === 0 ? (
        <div className="mt-4 flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--hairline)] text-xs text-[var(--text-muted)]">
          {isSyncing ? (
            <LoadingSpinnerRing label="正在从东财 F10 同步主营构成数据..." size="sm" />
          ) : (
            <span>当前分类维度暂无已披露主营构成记录</span>
          )}
        </div>
      ) : (
        <div className="mt-4 grid gap-[var(--grid-gap)] lg:grid-cols-12">
          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20 p-3 lg:col-span-5">
            <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>{historySeries.length > 1 ? "近多期收入占比演变" : "当期收入占比"}</span>
              <span className="num-tabular">
                {formatReportPeriodLabel(data.selected_report_date)}
              </span>
            </div>
            <div className="h-60 w-full">{option ? <EChartsCanvas option={option} /> : null}</div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[var(--hairline)] lg:col-span-7">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hairline)] bg-[var(--surface-muted)]/40 text-[11px] font-medium text-[var(--text-muted)]">
                  <th className="px-3 py-2.5">项目名称</th>
                  <th className="px-3 py-2.5 text-right">主营收入</th>
                  <th className="px-3 py-2.5 text-right">收入占比</th>
                  <th className="px-3 py-2.5 text-right">主营成本</th>
                  <th className="px-3 py-2.5 text-right">
                    <span className="inline-flex items-center justify-end">
                      毛利率
                      <GlossaryTip termKey="gross_margin" size="xs" />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {items.map((item) => {
                  const ratio = toFiniteNum(item.revenue_ratio);
                  const barPct = ratio !== null ? Math.min(Math.max(ratio * 100, 0), 100) : 0;
                  return (
                    <tr
                      key={item.item_name}
                      className="transition-colors hover:bg-[var(--surface-muted)]/25"
                    >
                      <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                        {item.item_name}
                      </td>
                      <td className="num-tabular px-3 py-2.5 text-right text-[var(--text-primary)]">
                        {formatCnAmount(item.revenue)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-[var(--surface-muted)] sm:block">
                            <div
                              className="h-full rounded-full bg-[var(--accent)]"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span className="num-tabular w-14 text-right text-[var(--text-primary)]">
                            {formatRatioPct(item.revenue_ratio)}
                          </span>
                        </div>
                      </td>
                      <td className="num-tabular px-3 py-2.5 text-right text-[var(--text-muted)]">
                        {formatCnAmount(item.cost)}
                      </td>
                      <td className="num-tabular px-3 py-2.5 text-right font-medium text-[var(--text-primary)]">
                        {formatRatioPct(item.gross_margin)}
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
