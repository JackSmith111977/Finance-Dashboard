"use client";

import { Play, RefreshCcw } from "lucide-react";
import { useState } from "react";

import { InlineSpinner } from "@/components/ui/loading-feedback";
import type { SyncTriggerRequest, SyncTriggerResponse } from "@/lib/api/client";

interface ManualSyncCardProps {
  isPending: boolean;
  pendingScope: "WATCHED_POOL" | "ASSET_LIST" | "ASSET" | null;
  lastTriggerResult: SyncTriggerResponse | null;
  opError: string | null;
  onTrigger: (req: SyncTriggerRequest) => void;
}

/**
 * 数据中心手动同步调度卡：支持关注池 / 全市场清单 / 指定单标的按需触发增量或全历史重刷。
 */
export function ManualSyncCard({
  isPending,
  pendingScope,
  lastTriggerResult,
  opError,
  onTrigger,
}: ManualSyncCardProps) {
  const [forceSync, setForceSync] = useState(false);
  const [fullRefresh, setFullRefresh] = useState(false);
  const [singleAssetId, setSingleAssetId] = useState("");

  const trimmedAssetId = singleAssetId.trim().toUpperCase();

  return (
    <section className="surface-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">手动同步与按需全量校准</h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            日常默认按水位增量补齐；勾选「全量历史重刷」可从历史起点原地覆写校准复权因子与送转股息率（不删旧行、保留个人数据）。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-3 py-1 text-xs">
            <input
              type="checkbox"
              checked={forceSync || fullRefresh}
              disabled={fullRefresh}
              onChange={(e) => setForceSync(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
            />
            <span>强制跳过退避 (force)</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1 text-xs text-amber-700 dark:text-amber-300">
            <input
              type="checkbox"
              checked={fullRefresh}
              onChange={(e) => setFullRefresh(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-amber-500"
            />
            <span>全量历史重刷 (full_refresh)</span>
          </label>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            onTrigger({
              scope: "WATCHED_POOL",
              force: forceSync || fullRefresh,
              full_refresh: fullRefresh,
            })
          }
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pendingScope === "WATCHED_POOL" ? (
            <InlineSpinner className="text-[var(--accent-foreground)]" label="正在触发关注池同步" />
          ) : fullRefresh ? (
            <RefreshCcw className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          <span>
            {fullRefresh ? "全量重刷关注池与已入库 ETF" : "同步关注池日线 (WATCHED_POOL)"}
          </span>
        </button>

        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            onTrigger({
              scope: "ASSET_LIST",
              force: forceSync || fullRefresh,
              full_refresh: false,
            })
          }
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface)] disabled:opacity-50"
        >
          {pendingScope === "ASSET_LIST" ? (
            <InlineSpinner label="正在触发全市场清单同步" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          <span>同步全市场标的清单 (ASSET_LIST)</span>
        </button>

        <div className="flex items-center gap-1.5 sm:ml-auto">
          <input
            type="text"
            value={singleAssetId}
            onChange={(e) => setSingleAssetId(e.target.value)}
            placeholder="指定标的如 510050.SSE"
            className="font-mono-code w-44 rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
          />
          <button
            type="button"
            disabled={isPending || !trimmedAssetId}
            onClick={() =>
              onTrigger({
                scope: "ASSET",
                target_id: trimmedAssetId,
                force: forceSync || fullRefresh,
                full_refresh: fullRefresh,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface)] disabled:opacity-50"
          >
            {pendingScope === "ASSET" ? (
              <InlineSpinner label="正在触发单标的同步" />
            ) : (
              <RefreshCcw className="h-3.5 w-3.5" />
            )}
            <span>{fullRefresh ? "单标的全量重刷" : "同步单标的"}</span>
          </button>
        </div>
      </div>

      {lastTriggerResult ? (
        <div className="num-tabular mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-400">
          已受理同步任务{" "}
          <code className="font-mono-code font-semibold">{lastTriggerResult.job_id}</code> · 入队{" "}
          {lastTriggerResult.queued_count} 项 · 退避跳过 {lastTriggerResult.skipped_cooldown_count}{" "}
          项
        </div>
      ) : null}

      {opError ? (
        <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-400">
          {opError}
        </div>
      ) : null}
    </section>
  );
}
