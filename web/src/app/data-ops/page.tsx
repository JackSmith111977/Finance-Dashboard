"use client";

import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { useState } from "react";

import {
  InlineSpinner,
  ShimmerBlock,
  SyncStatusPill,
  TopLoadingBar,
} from "@/components/ui/loading-feedback";
import { OpsLogsCard } from "@/features/data-ops/components/ops-logs-card";
import { SyncTasksCard } from "@/features/data-ops/components/sync-tasks-card";
import {
  useBackendAvailability,
  useResetBreakerMutation,
  useSyncStatusQuery,
  useTriggerSyncMutation,
} from "@/features/watchlist/api/hooks";
import {
  ApiError,
  type BreakerStateDTO,
  type SyncFailureItemDTO,
  type SyncTriggerResponse,
} from "@/lib/api/client";
import { cn } from "@/lib/utils";

const DOMAIN_LABELS: Record<string, string> = {
  sina: "新浪财经 (sina)",
  em_push2: "东方财富行情 (em_push2)",
  em_datacenter: "东方财富中心 (em_datacenter)",
  tx: "腾讯证券 (tx)",
  csindex: "中证指数 (csindex)",
  legulegu: "乐咕乐咕估值 (legulegu)",
};

const SCHEDULER_JOB_LABELS: Record<string, string> = {
  daily_asset_list_sync: "盘后全市场清单",
  daily_watched_pool_sync: "盘后关注池日刷",
  startup_catchup_sync: "开机漏拉补偿",
};

function getBreakerBadgeClass(state: BreakerStateDTO["state"]): string {
  switch (state) {
    case "CLOSED":
      return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400";
    case "OPEN":
      return "bg-rose-500/15 text-rose-600 dark:text-rose-400";
    case "HALF_OPEN":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
  }
}

function formatNextRunTime(iso: string | null | undefined): string {
  if (!iso) return "已触发 / 单次";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * 数据中心与爬虫熔断运维页（/data-ops）：
 * 观测 PostgreSQL 与双 Schema 就绪态、行情水位、任务运行/失败重试、6 域名熔断与实时结构化日志。
 */
export default function DataOpsPage() {
  const { isLiveApi, health, isChecking, refetchHealth } = useBackendAvailability();
  const syncStatusQuery = useSyncStatusQuery(isLiveApi);
  const triggerSyncMutation = useTriggerSyncMutation();
  const resetBreakerMutation = useResetBreakerMutation();

  const [forceSync, setForceSync] = useState(false);
  const [pendingScope, setPendingScope] = useState<"WATCHED_POOL" | "ASSET_LIST" | null>(null);
  const [retryingKey, setRetryingKey] = useState<string | null>(null);
  const [lastTriggerResult, setLastTriggerResult] = useState<SyncTriggerResponse | null>(null);
  const [opError, setOpError] = useState<string | null>(null);

  const handleTrigger = async (scope: "WATCHED_POOL" | "ASSET_LIST") => {
    setOpError(null);
    setPendingScope(scope);
    try {
      const res = await triggerSyncMutation.mutateAsync({ scope, force: forceSync });
      setLastTriggerResult(res);
    } catch (err) {
      setOpError(err instanceof ApiError ? err.formatWithTrace() : "触发同步失败");
    } finally {
      setPendingScope(null);
    }
  };

  const handleRetryFailure = async (item: SyncFailureItemDTO) => {
    const key = `${item.target_key}_${item.data_type}`;
    setOpError(null);
    setRetryingKey(key);
    try {
      const isAssetList = item.target_key === "CN_ALL" || item.data_type === "ASSET_LIST";
      const res = await triggerSyncMutation.mutateAsync(
        isAssetList
          ? { scope: "ASSET_LIST", force: true }
          : { scope: "ASSET", target_id: item.target_key, force: true },
      );
      setLastTriggerResult(res);
    } catch (err) {
      setOpError(err instanceof ApiError ? err.formatWithTrace() : `重试 ${item.target_key} 失败`);
    } finally {
      setRetryingKey(null);
    }
  };

  const handleResetBreaker = async (domain: string) => {
    setOpError(null);
    try {
      await resetBreakerMutation.mutateAsync(domain);
    } catch (err) {
      setOpError(err instanceof ApiError ? err.formatWithTrace() : `重置熔断器 ${domain} 失败`);
    }
  };

  const syncData = syncStatusQuery.data;
  const runningJobsCount = syncData?.running_jobs?.length ?? 0;
  const scheduledJobs = syncData?.scheduled_jobs ?? [];
  const isOpsBusy =
    isChecking ||
    syncStatusQuery.isFetching ||
    triggerSyncMutation.isPending ||
    runningJobsCount > 0;
  const showBreakerSkeleton =
    isLiveApi && syncStatusQuery.isLoading && (syncData?.breakers?.length ?? 0) === 0;

  return (
    <div className="space-y-4">
      {/* 头部状态与健康探活卡 */}
      <section className="surface-card relative p-5">
        <TopLoadingBar active={isOpsBusy} />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-medium tracking-tight">数据中心与熔断运维</h1>
              {triggerSyncMutation.isPending ? (
                <SyncStatusPill label="下发同步中" />
              ) : runningJobsCount > 0 ? (
                <SyncStatusPill label={`运行中任务 (${runningJobsCount})`} />
              ) : null}
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              实时监测后端健康状态、行情水位日期、任务队列与失败退避、6 域名熔断器与结构化日志流。
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void refetchHealth();
              if (isLiveApi) void syncStatusQuery.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isChecking && "animate-spin")} />
            <span>刷新状态</span>
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/60 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>API / PostgreSQL 连通</span>
              <Database className="h-3.5 w-3.5" />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              {isLiveApi ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    服务正常 ({health?.version ?? "-"})
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 text-amber-500" />
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {health ? `降级 (${health.database})` : "未连接后端服务"}
                  </span>
                </>
              )}
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Schema：{health?.schemas?.length ? health.schemas.join(", ") : "暂未探测到"}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/60 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>行情最新交易日水位</span>
              <Activity className="h-3.5 w-3.5" />
            </div>
            <div className="num-tabular mt-1.5 text-base font-semibold text-[var(--text-primary)]">
              {syncData?.market_latest_trade_date ?? "--"}
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              进行/排队：{runningJobsCount} 项 · 最近完成：{syncData?.recent_completed?.length ?? 0}{" "}
              项
            </p>
          </div>

          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/60 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>熔断异常域名 / 失败冷却</span>
              <ShieldAlert className="h-3.5 w-3.5" />
            </div>
            <div className="num-tabular mt-1.5 text-base font-semibold text-[var(--text-primary)]">
              {syncData ? (syncData.breakers ?? []).filter((b) => b.state !== "CLOSED").length : 0}{" "}
              <span className="text-xs font-normal text-[var(--text-muted)]">
                / {syncData?.breakers?.length ?? 6}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              失败退避标的：{syncData?.recent_failures?.length ?? 0} 条
            </p>
          </div>
        </div>

        {isLiveApi && scheduledJobs.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--hairline)] pt-3 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
              <Clock className="h-3 w-3" />
              定时调度器：
            </span>
            {scheduledJobs.map((job) => (
              <span
                key={job.id}
                className="num-tabular rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)]/50 px-2.5 py-0.5"
              >
                {SCHEDULER_JOB_LABELS[job.id] ?? job.id} · {formatNextRunTime(job.next_run_time)}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {!isLiveApi ? (
        <section className="surface-card p-6 text-center text-xs text-[var(--text-secondary)]">
          当前前端运行在<strong className="text-[var(--text-primary)]">离线演示模式</strong>
          （未检测到就绪的 FastAPI + PostgreSQL 实例）。启动后端 API 与 PostgreSQL
          后点击右上角「刷新状态」，即可使用真实同步触发、任务监控、域名熔断与实时日志观测。
        </section>
      ) : (
        <>
          {/* 任务状态与队列观测台 */}
          <SyncTasksCard
            syncData={syncData}
            isLoading={syncStatusQuery.isLoading && !syncData}
            isFetching={syncStatusQuery.isFetching}
            retryingKey={retryingKey}
            onRetryFailure={(item) => {
              void handleRetryFailure(item);
            }}
          />

          {/* 手动同步调度卡 */}
          <section className="surface-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold">手动同步调度</h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  默认尊重标的级 L2
                  指数退避冷却；勾选强制同步可跳过单标的退避（仍受域名硬熔断保护）。
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-3 py-1 text-xs">
                <input
                  type="checkbox"
                  checked={forceSync}
                  onChange={(e) => setForceSync(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                />
                <span>强制跳过退避 (force)</span>
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={triggerSyncMutation.isPending}
                onClick={() => {
                  void handleTrigger("WATCHED_POOL");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {pendingScope === "WATCHED_POOL" ? (
                  <InlineSpinner
                    className="text-[var(--accent-foreground)]"
                    label="正在触发关注池同步"
                  />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>同步关注池日线 (WATCHED_POOL)</span>
              </button>

              <button
                type="button"
                disabled={triggerSyncMutation.isPending}
                onClick={() => {
                  void handleTrigger("ASSET_LIST");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface)] disabled:opacity-50"
              >
                {pendingScope === "ASSET_LIST" ? (
                  <InlineSpinner label="正在触发全市场清单同步" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>同步全市场标的清单 (ASSET_LIST)</span>
              </button>
            </div>

            {lastTriggerResult ? (
              <div className="num-tabular mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-400">
                已受理同步任务{" "}
                <code className="font-mono-code font-semibold">{lastTriggerResult.job_id}</code> ·
                入队 {lastTriggerResult.queued_count} 项 · 退避跳过{" "}
                {lastTriggerResult.skipped_cooldown_count} 项
              </div>
            ) : null}

            {opError ? (
              <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-400">
                {opError}
              </div>
            ) : null}
          </section>

          {/* 6 域名熔断器运维表 */}
          <section className="surface-card relative overflow-hidden">
            <TopLoadingBar active={syncStatusQuery.isFetching} />
            <div className="border-b border-[var(--hairline)] px-5 py-3.5">
              <h2 className="text-[15px] font-semibold">外部数据源域名熔断状态（6 桶隔离）</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--hairline)] bg-[var(--surface-muted)]/50 text-[11px] text-[var(--text-muted)]">
                    <th className="px-5 py-2.5 font-medium">域名桶</th>
                    <th className="px-4 py-2.5 font-medium">熔断状态</th>
                    <th className="px-4 py-2.5 text-right font-medium">连续失败次数</th>
                    <th className="px-4 py-2.5 text-right font-medium">剩余冷却（秒）</th>
                    <th className="px-5 py-2.5 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody
                  className={cn(
                    "divide-y divide-[var(--hairline)] transition-opacity duration-150",
                    syncStatusQuery.isFetching && !showBreakerSkeleton && "opacity-75",
                  )}
                >
                  {showBreakerSkeleton
                    ? Array.from({ length: 6 }).map((_, idx) => (
                        <tr key={idx}>
                          <td className="px-5 py-3">
                            <ShimmerBlock className="h-3.5 w-36" />
                          </td>
                          <td className="px-4 py-3">
                            <ShimmerBlock className="h-5 w-16 rounded-full" />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <ShimmerBlock className="ml-auto h-3.5 w-8" />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <ShimmerBlock className="ml-auto h-3.5 w-10" />
                          </td>
                          <td className="px-5 py-3 text-right">
                            <ShimmerBlock className="ml-auto h-6 w-20 rounded-lg" />
                          </td>
                        </tr>
                      ))
                    : (syncData?.breakers ?? []).map((breaker) => (
                        <tr key={breaker.domain} className="hover:bg-[var(--surface-muted)]/30">
                          <td className="px-5 py-3 font-medium text-[var(--text-primary)]">
                            {DOMAIN_LABELS[breaker.domain] ?? breaker.domain}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                                getBreakerBadgeClass(breaker.state),
                              )}
                            >
                              {breaker.state}
                            </span>
                          </td>
                          <td className="num-tabular px-4 py-3 text-right">
                            {breaker.consecutive_failures}
                          </td>
                          <td className="num-tabular px-4 py-3 text-right">
                            {breaker.cooldown_remaining_sec}s
                          </td>
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              disabled={resetBreakerMutation.isPending}
                              onClick={() => {
                                void handleResetBreaker(breaker.domain);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>重置熔断</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 结构化日志观测台 */}
          <OpsLogsCard enabled={isLiveApi} />
        </>
      )}
    </div>
  );
}
