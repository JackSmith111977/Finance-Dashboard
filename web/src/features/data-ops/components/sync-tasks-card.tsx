"use client";

import { ChevronDown, ChevronUp, RotateCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  InlineSpinner,
  ShimmerBlock,
  SyncStatusPill,
  TopLoadingBar,
} from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import type {
  SyncCompletedItemDTO,
  SyncFailureItemDTO,
  SyncRunningJobDTO,
  SyncStatusResponse,
} from "@/lib/api/client";
import { cn } from "@/lib/utils";

type TaskTab = "active" | "failed" | "completed";

const DATA_TYPE_LABELS: Record<string, string> = {
  DAILY_QUOTE: "日线行情",
  VALUATION: "日度估值",
  ASSET_LIST: "标的清单",
};

function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatDurationSec(sec: number | undefined): string {
  const safe = Math.max(0, sec ?? 0);
  if (safe < 60) return `${safe}s`;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function TargetTitle({ targetKey, assetName }: { targetKey: string; assetName?: string | null }) {
  const label = assetName || targetKey;
  if (targetKey === "CN_ALL") {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate font-medium text-[var(--text-primary)]">{label}</span>
        <span className="font-mono-code shrink-0 text-[11px] text-[var(--text-muted)]">
          {targetKey}
        </span>
      </div>
    );
  }
  return (
    <Link
      href={`/asset/${encodeURIComponent(targetKey)}`}
      className="group/asset flex min-w-0 items-center gap-2"
    >
      <span className="truncate font-medium text-[var(--text-primary)] group-hover/asset:underline">
        {label}
      </span>
      <span className="font-mono-code shrink-0 text-[11px] text-[var(--text-muted)]">
        {targetKey}
      </span>
    </Link>
  );
}

interface SyncTasksCardProps {
  syncData: SyncStatusResponse | undefined;
  isLoading: boolean;
  isFetching: boolean;
  retryingKey: string | null;
  onRetryFailure: (item: SyncFailureItemDTO) => void;
}

/**
 * 数据中心任务观测台（进行中/排队中、失败与退避重试、最近完成记录）。
 */
export function SyncTasksCard({
  syncData,
  isLoading,
  isFetching,
  retryingKey,
  onRetryFailure,
}: SyncTasksCardProps) {
  const [activeTab, setActiveTab] = useState<TaskTab>("active");
  const [expandedFailureKey, setExpandedFailureKey] = useState<string | null>(null);

  const runningJobs: SyncRunningJobDTO[] = syncData?.running_jobs ?? [];
  const failures: SyncFailureItemDTO[] = syncData?.recent_failures ?? [];
  const completed: SyncCompletedItemDTO[] = syncData?.recent_completed ?? [];

  const tabOptions: SegmentedOption<TaskTab>[] = [
    {
      value: "active",
      label: "进行中 / 排队",
      badge: runningJobs.length > 0 ? String(runningJobs.length) : undefined,
    },
    {
      value: "failed",
      label: "失败与退避",
      badge: failures.length > 0 ? String(failures.length) : undefined,
    },
    {
      value: "completed",
      label: "最近完成",
      badge: completed.length > 0 ? String(completed.length) : undefined,
    },
  ];

  return (
    <section className="surface-card relative overflow-hidden">
      <TopLoadingBar active={isFetching} />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-[15px] font-semibold">任务状态与队列观测</h2>
          {runningJobs.length > 0 ? (
            <SyncStatusPill label={`高频追踪中 (${runningJobs.length} 项 · 2.5s)`} />
          ) : null}
        </div>
        <SegmentedControl
          size="sm"
          options={tabOptions}
          value={activeTab}
          onChange={setActiveTab}
        />
      </div>

      <div
        className={cn(
          "p-4 transition-opacity duration-150",
          isFetching && !isLoading && "opacity-80",
        )}
      >
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <ShimmerBlock className="h-4 w-24" />
                  <ShimmerBlock className="h-3.5 w-16" />
                </div>
                <ShimmerBlock className="h-5 w-20 rounded-full" />
              </div>
            ))}
          </div>
        ) : activeTab === "active" ? (
          runningJobs.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              当前无运行中或排队等待同步的任务；后台每 15 秒自动巡检一次。
            </p>
          ) : (
            <div className="space-y-2">
              {runningJobs.map((job) => {
                const isRunning = (job.status ?? "RUNNING") === "RUNNING";
                return (
                  <div
                    key={`${job.target_key}_${job.data_type}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/45 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <TargetTitle targetKey={job.target_key} assetName={job.asset_name} />
                      <span className="shrink-0 rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {DATA_TYPE_LABELS[job.data_type] ?? job.data_type}
                      </span>
                      <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
                        {job.provider}
                      </span>
                    </div>

                    <div className="num-tabular flex shrink-0 items-center gap-2.5">
                      {isRunning ? (
                        <>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            已耗时 {formatDurationSec(job.elapsed_sec)}
                          </span>
                          <SyncStatusPill label="执行中" />
                        </>
                      ) : (
                        <span className="rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                          排队等待
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : activeTab === "failed" ? (
          failures.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              当前无同步失败或处于 L2 退避冷却中的标的。
            </p>
          ) : (
            <div className="space-y-2">
              {failures.map((item) => {
                const rowKey = `${item.target_key}_${item.data_type}`;
                const expanded = expandedFailureKey === rowKey;
                const isRetrying = retryingKey === rowKey;
                const cooldownSec = item.cooldown_remaining_sec ?? 0;

                return (
                  <div
                    key={rowKey}
                    className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/45 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <TargetTitle targetKey={item.target_key} assetName={item.asset_name} />
                        <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                          {DATA_TYPE_LABELS[item.data_type] ?? item.data_type}
                        </span>
                        <span className="num-tabular rounded-full bg-rose-500/12 px-2 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                          失败 {item.retry_count} 次
                        </span>
                        {cooldownSec > 0 ? (
                          <span className="num-tabular rounded-full bg-amber-500/12 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                            冷却剩余 {formatDurationSec(cooldownSec)}
                          </span>
                        ) : (
                          <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                            冷却已到期
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedFailureKey((prev) => (prev === rowKey ? null : rowKey))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <span>{expanded ? "收起原因" : "详情"}</span>
                          {expanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isRetrying}
                          onClick={() => onRetryFailure(item)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          {isRetrying ? (
                            <InlineSpinner className="h-3 w-3 text-[var(--accent-foreground)]" />
                          ) : (
                            <RotateCw className="h-3 w-3" />
                          )}
                          <span>强制重试</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span
                        className={cn(
                          "min-w-0 flex-1 text-rose-600 dark:text-rose-400",
                          expanded ? "break-all whitespace-pre-wrap" : "truncate",
                        )}
                      >
                        {item.error_message ?? "未知上游错误"}
                      </span>
                      <span className="num-tabular shrink-0 text-[var(--text-muted)]">
                        最近尝试：{formatDateTimeShort(item.last_attempt_at)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : completed.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--text-muted)]">
            暂无最近同步成功记录。
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hairline)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-2 pr-3 font-medium">标的 / 任务</th>
                  <th className="px-3 py-2 font-medium">数据类型</th>
                  <th className="px-3 py-2 font-medium">数据源</th>
                  <th className="px-3 py-2 text-right font-medium">水位日期</th>
                  <th className="py-2 pl-3 text-right font-medium">最近完成时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {completed.map((item) => (
                  <tr
                    key={`${item.target_key}_${item.data_type}`}
                    className="hover:bg-[var(--surface-muted)]/35"
                  >
                    <td className="py-2.5 pr-3">
                      <TargetTitle targetKey={item.target_key} assetName={item.asset_name} />
                    </td>
                    <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                      {DATA_TYPE_LABELS[item.data_type] ?? item.data_type}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--text-muted)]">{item.provider}</td>
                    <td className="num-tabular px-3 py-2.5 text-right text-[var(--text-primary)]">
                      {item.watermark_date ?? "--"}
                    </td>
                    <td className="num-tabular py-2.5 pl-3 text-right text-[var(--text-muted)]">
                      {formatDateTimeShort(item.last_success_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
