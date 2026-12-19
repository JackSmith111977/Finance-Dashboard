"use client";

import { CalendarClock, RefreshCw, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { SyncStatusPill, TopLoadingBar, useDelayedLoading } from "@/components/ui/loading-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import { getReportTemplateLabel } from "../../watchlist/components/asset-detail-header";
import {
  useFinancialMetricsQuery,
  useFinancialStatementsQuery,
  useFinancialSummaryQuery,
  useTriggerFinancialSyncMutation,
} from "../api/hooks";
import { formatReportPeriodLabel } from "../format";
import {
  getDemoFinancialMetrics,
  getDemoFinancialStatements,
  getDemoFinancialSummary,
} from "../mock-financials";
import { FinancialBalanceCard } from "./financial-balance-card";
import { FinancialEfficiencySection } from "./financial-efficiency-section";
import { FinancialGrowthSection } from "./financial-growth-section";
import { FinancialHealthCard } from "./financial-health-card";
import { FinancialProfitSection } from "./financial-profit-section";
import { FinancialQualitySection } from "./financial-quality-section";
import { FinancialDashboardSkeleton } from "./financial-skeleton";
import { FinancialStatementsTable } from "./financial-statements-table";

interface FinancialsTabWorkspaceProps {
  assetId: string;
  assetName: string;
  reportTemplate: string;
  isLiveApi: boolean;
}

/**
 * 个股详情页「财报分析」Tab 顶层编排工作台（Studio Minimal .surface-card + 分层防闪烁加载 + 零请求年份联动）。
 */
export function FinancialsTabWorkspace({
  assetId,
  assetName,
  reportTemplate,
  isLiveApi,
}: FinancialsTabWorkspaceProps) {
  const [subView, setSubView] = useState<"dashboard" | "statements">("dashboard");
  const [periodScope, setPeriodScope] = useState<"TTM" | "FY" | "SINGLE_Q">("FY");
  const [selectedReportDate, setSelectedReportDate] = useState<string | null>(null);
  const [statementType, setStatementType] = useState<
    "INCOME_STATEMENT" | "BALANCE_SHEET" | "CASH_FLOW"
  >("INCOME_STATEMENT");
  const [statementView, setStatementView] = useState<"CUMULATIVE" | "SINGLE_Q">("CUMULATIVE");

  const summaryQuery = useFinancialSummaryQuery(assetId, periodScope, isLiveApi);
  const metricsQuery = useFinancialMetricsQuery(assetId, periodScope, 20, isLiveApi);
  const statementsQuery = useFinancialStatementsQuery(
    assetId,
    statementType,
    statementView,
    12,
    isLiveApi && subView === "statements",
  );
  const syncMutation = useTriggerFinancialSyncMutation(assetId);

  const summaryData = useMemo(
    () =>
      isLiveApi ? summaryQuery.data : getDemoFinancialSummary(assetId, periodScope, reportTemplate),
    [assetId, isLiveApi, periodScope, reportTemplate, summaryQuery.data],
  );

  const metricsData = useMemo(
    () =>
      isLiveApi ? metricsQuery.data : getDemoFinancialMetrics(assetId, periodScope, reportTemplate),
    [assetId, isLiveApi, periodScope, reportTemplate, metricsQuery.data],
  );

  const statementsData = useMemo(
    () =>
      isLiveApi
        ? statementsQuery.data
        : getDemoFinancialStatements(assetId, statementType, statementView),
    [assetId, isLiveApi, statementType, statementView, statementsQuery.data],
  );

  const items = useMemo(() => metricsData?.items ?? [], [metricsData?.items]);
  const latestPoint = useMemo(() => {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].revenue !== null || items[i].parent_net_profit !== null) {
        return items[i];
      }
    }
    return items[items.length - 1] ?? summaryData?.headline_metrics ?? null;
  }, [items, summaryData?.headline_metrics]);

  const activePoint = useMemo(() => {
    if (!selectedReportDate) return latestPoint;
    return items.find((item) => item.report_date === selectedReportDate) ?? latestPoint;
  }, [items, latestPoint, selectedReportDate]);

  const effectiveTemplate =
    summaryData?.report_template ?? metricsData?.report_template ?? reportTemplate ?? "GENERAL";
  const freshness = summaryData?.freshness ?? metricsData?.freshness;

  const isColdLoading =
    isLiveApi &&
    (summaryQuery.isLoading || metricsQuery.isLoading) &&
    items.length === 0 &&
    !summaryData?.headline_metrics;
  const isSyncingWithoutData =
    freshness?.sync_status === "SYNCING" && items.length === 0 && !activePoint;
  const showDashboardSkeleton = isColdLoading || isSyncingWithoutData;

  const rawRefreshing =
    isLiveApi &&
    (summaryQuery.isFetching ||
      metricsQuery.isFetching ||
      statementsQuery.isFetching ||
      freshness?.sync_status === "SYNCING");
  const isRefreshing = useDelayedLoading(rawRefreshing, 200);

  const handleToggleDate = (reportDate: string) => {
    setSelectedReportDate((prev) => (prev === reportDate ? null : reportDate));
  };

  return (
    <div className="space-y-[var(--grid-gap)]">
      {/* 顶栏控制条 */}
      <div className="surface-card relative flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <TopLoadingBar active={isRefreshing} />

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl
            size="sm"
            value={subView}
            onChange={setSubView}
            options={[
              { value: "dashboard", label: "客观五维看板" },
              { value: "statements", label: "原始三表钻取" },
            ]}
          />
          {subView === "dashboard" ? (
            <SegmentedControl
              size="sm"
              value={periodScope}
              onChange={(next) => {
                setPeriodScope(next);
                setSelectedReportDate(null);
              }}
              options={[
                { value: "FY", label: "年报 FY" },
                { value: "TTM", label: "滚动 TTM" },
                { value: "SINGLE_Q", label: "单季 Q" },
              ]}
            />
          ) : null}
          <span className="rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            {getReportTemplateLabel(effectiveTemplate)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {selectedReportDate && subView === "dashboard" ? (
            <button
              type="button"
              onClick={() => setSelectedReportDate(null)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-1 font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/15"
            >
              <span>
                已锁定 {formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}
              </span>
              <RotateCcw className="h-3 w-3" />
            </button>
          ) : null}

          {activePoint?.announce_date ? (
            <span className="font-mono-code inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <CalendarClock className="h-3.5 w-3.5" />
              披露 {activePoint.announce_date}
            </span>
          ) : null}

          {isLiveApi ? (
            <button
              type="button"
              disabled={syncMutation.isPending}
              onClick={() => syncMutation.mutate({ mode: "incremental" })}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", syncMutation.isPending && "animate-spin")} />
              同步最新财报
            </button>
          ) : (
            <span className="rounded-full border border-[var(--hairline)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
              离线演示样本 · {assetName}
            </span>
          )}
        </div>
      </div>

      {/* 同步提示条 */}
      {freshness?.sync_status === "SYNCING" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-sky-700 dark:text-sky-300">
          <div className="flex items-center gap-2">
            <SyncStatusPill label="财报拉取中" />
            <span>正在后台按多通道拉取近 8 年三表并计算指标，完成后自动刷新...</span>
          </div>
        </div>
      ) : freshness?.sync_status === "DEFERRED" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
          <span>
            财报通道触发退避冷却（剩余约 {freshness.retry_after_sec ?? 60} 秒），当前展示已有快照。
          </span>
          <Link href="/data-ops" className="font-medium underline hover:opacity-80">
            前往数据中心运维 →
          </Link>
        </div>
      ) : null}

      {subView === "dashboard" ? (
        showDashboardSkeleton ? (
          <FinancialDashboardSkeleton syncing={freshness?.sync_status === "SYNCING"} />
        ) : items.length === 0 && !activePoint ? (
          <div className="surface-card flex h-56 flex-col items-center justify-center gap-2 border-dashed p-6 text-center text-xs text-[var(--text-muted)]">
            <span>暂无该标的已落库的财报快照</span>
            {isLiveApi ? (
              <button
                type="button"
                onClick={() => syncMutation.mutate({ mode: "incremental" })}
                className="rounded-[var(--radius-s)] border border-[var(--accent)] px-3 py-1.5 font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10"
              >
                立即抓取近 8 年财报
              </button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-[var(--grid-gap)]">
            <FinancialHealthCard
              items={items}
              point={activePoint}
              reportTemplate={effectiveTemplate}
              isRefreshing={isRefreshing}
            />
            <FinancialProfitSection
              items={items}
              activePoint={activePoint}
              reportTemplate={effectiveTemplate}
              isRefreshing={isRefreshing}
            />
            <FinancialGrowthSection
              items={items}
              activePoint={activePoint}
              selectedReportDate={selectedReportDate}
              onSelectReportDate={handleToggleDate}
              isRefreshing={isRefreshing}
            />
            <FinancialQualitySection
              items={items}
              activePoint={activePoint}
              reportTemplate={effectiveTemplate}
              isRefreshing={isRefreshing}
            />
            <FinancialBalanceCard
              items={items}
              activePoint={activePoint}
              reportTemplate={effectiveTemplate}
              onSelectReportDate={handleToggleDate}
              isRefreshing={isRefreshing}
            />
            <FinancialEfficiencySection
              items={items}
              activePoint={activePoint}
              reportTemplate={effectiveTemplate}
              isRefreshing={isRefreshing}
            />
          </div>
        )
      ) : (
        <FinancialStatementsTable
          data={statementsData}
          isLoading={isLiveApi && statementsQuery.isLoading && !statementsData}
          isRefreshing={isRefreshing}
          isSyncingFull={syncMutation.isPending}
          statementType={statementType}
          view={statementView}
          onChangeStatementType={setStatementType}
          onChangeView={setStatementView}
          onTriggerFullHistory={() => syncMutation.mutate({ mode: "full_history" })}
        />
      )}
    </div>
  );
}
