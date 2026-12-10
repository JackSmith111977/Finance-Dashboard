"use client";

import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { useState } from "react";

import {
  useBackendAvailability,
  useResetBreakerMutation,
  useSyncStatusQuery,
  useTriggerSyncMutation,
} from "@/features/watchlist/api/hooks";
import { ApiError, type BreakerStateDTO, type SyncTriggerResponse } from "@/lib/api/client";
import { cn } from "@/lib/utils";

const DOMAIN_LABELS: Record<string, string> = {
  sina: "新浪财经 (sina)",
  em_push2: "东方财富行情 (em_push2)",
  em_datacenter: "东方财富中心 (em_datacenter)",
  tx: "腾讯证券 (tx)",
  csindex: "中证指数 (csindex)",
  legulegu: "乐咕乐咕估值 (legulegu)",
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

/**
 * 数据中心与爬虫熔断运维页（/data-ops）：
 * 观测 PostgreSQL 与双 Schema 就绪态、行情水位、6 域名熔断状态并支持手动同步与熔断恢复。
 */
export default function DataOpsPage() {
  const { isLiveApi, health, isChecking, refetchHealth } = useBackendAvailability();
  const syncStatusQuery = useSyncStatusQuery(isLiveApi);
  const triggerSyncMutation = useTriggerSyncMutation();
  const resetBreakerMutation = useResetBreakerMutation();

  const [forceSync, setForceSync] = useState(false);
  const [lastTriggerResult, setLastTriggerResult] = useState<SyncTriggerResponse | null>(null);
  const [opError, setOpError] = useState<string | null>(null);

  const handleTrigger = async (scope: "WATCHED_POOL" | "ASSET_LIST") => {
    setOpError(null);
    try {
      const res = await triggerSyncMutation.mutateAsync({ scope, force: forceSync });
      setLastTriggerResult(res);
    } catch (err) {
      setOpError(err instanceof ApiError ? err.formatWithTrace() : "触发同步失败");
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

  return (
    <div className="space-y-4">
      {/* 头部状态与健康探活卡 */}
      <section className="surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-medium tracking-tight">数据中心与熔断运维</h1>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              实时监测后端健康状态、行情水位日期、AKShare 六大外部源域名熔断与手动调度。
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
              运行中任务：{syncData?.running_jobs?.length ?? 0} 个
            </p>
          </div>

          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/60 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>熔断异常域名</span>
              <ShieldAlert className="h-3.5 w-3.5" />
            </div>
            <div className="num-tabular mt-1.5 text-base font-semibold text-[var(--text-primary)]">
              {syncData ? (syncData.breakers ?? []).filter((b) => b.state !== "CLOSED").length : 0}{" "}
              <span className="text-xs font-normal text-[var(--text-muted)]">
                / {syncData?.breakers?.length ?? 6}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              最近失败标的：{syncData?.recent_failures?.length ?? 0} 条
            </p>
          </div>
        </div>
      </section>

      {!isLiveApi ? (
        <section className="surface-card p-6 text-center text-xs text-[var(--text-secondary)]">
          当前前端运行在<strong className="text-[var(--text-primary)]">离线演示模式</strong>
          （未检测到就绪的 FastAPI + PostgreSQL 实例）。 启动后端 API 与 PostgreSQL
          后点击右上角「刷新状态」，即可使用真实同步触发与域名熔断重置功能。
        </section>
      ) : (
        <>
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
                <Play className="h-3.5 w-3.5" />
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
                <Play className="h-3.5 w-3.5" />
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
          <section className="surface-card overflow-hidden">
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
                <tbody className="divide-y divide-[var(--hairline)]">
                  {(syncData?.breakers ?? []).map((breaker) => (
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

          {/* 最近失败与运行任务记录 */}
          <section className="surface-card p-5">
            <h2 className="text-[15px] font-semibold">最近同步失败标的（L2 退避队列）</h2>
            {syncData && (syncData.recent_failures?.length ?? 0) > 0 ? (
              <div className="mt-3 space-y-2">
                {(syncData.recent_failures ?? []).map((item) => (
                  <div
                    key={`${item.target_key}_${item.data_type}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/50 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono-code font-semibold">{item.target_key}</span>
                      <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {item.data_type}
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        重试次数 {item.retry_count}
                      </span>
                    </div>
                    <span className="truncate text-[11px] text-rose-600 dark:text-rose-400">
                      {item.error_message ?? "未知上游错误"}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--text-muted)]">暂无失败等待退避的任务记录。</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
