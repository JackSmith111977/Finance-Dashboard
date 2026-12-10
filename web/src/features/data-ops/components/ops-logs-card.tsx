"use client";

import { ChevronDown, ChevronRight, Pause, Play, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  InlineSpinner,
  ShimmerBlock,
  TopLoadingBar,
  useDelayedLoading,
} from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useSyncLogsQuery } from "@/features/watchlist/api/hooks";
import type { LogEntryDTO } from "@/lib/api/client";
import { cn } from "@/lib/utils";

type LogPreset = "core" | "error" | "all";
type LogCategory = "ALL" | "sync" | "provider" | "breaker" | "http" | "scheduler";

const PRESET_OPTIONS: SegmentedOption<LogPreset>[] = [
  { value: "core", label: "核心观测" },
  { value: "error", label: "仅告警与错误" },
  { value: "all", label: "全部日志" },
];

const CATEGORY_OPTIONS: Array<{ value: LogCategory; label: string }> = [
  { value: "ALL", label: "全部分类" },
  { value: "sync", label: "同步 (sync)" },
  { value: "provider", label: "上游 (provider)" },
  { value: "breaker", label: "熔断 (breaker)" },
  { value: "http", label: "请求 (http)" },
  { value: "scheduler", label: "调度 (scheduler)" },
];

function getLevelBadgeClass(level: string): string {
  switch (level.toUpperCase()) {
    case "ERROR":
    case "CRITICAL":
      return "bg-rose-500/15 text-rose-600 dark:text-rose-400";
    case "WARNING":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
    default:
      return "bg-[var(--surface-muted)] text-[var(--text-secondary)]";
  }
}

function formatLogTime(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatFieldsJson(entry: LogEntryDTO): string {
  try {
    return JSON.stringify(entry.fields ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

interface OpsLogsCardProps {
  enabled: boolean;
}

/**
 * 运维结构化日志观测器：默认屏蔽常规 HTTP 探活噪声，聚焦同步、上游降级、熔断迁移与慢请求异常。
 */
export function OpsLogsCard({ enabled }: OpsLogsCardProps) {
  const [preset, setPreset] = useState<LogPreset>("core");
  const [category, setCategory] = useState<LogCategory>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [expandedRowKeys, setExpandedRowKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const queryParams = useMemo(
    () => ({
      stream: (preset === "error" ? "error" : "app") as "app" | "error",
      level: (preset === "error" ? "WARNING" : "ALL") as "ALL" | "INFO" | "WARNING" | "ERROR",
      category,
      exclude_routine_http: preset !== "all",
      q: debouncedQuery || undefined,
      limit: 120,
    }),
    [category, debouncedQuery, preset],
  );

  const logsQuery = useSyncLogsQuery(queryParams, {
    enabled,
    autoRefresh: enabled && autoRefresh,
  });

  const showSearchSpinner = useDelayedLoading(enabled && logsQuery.isFetching, 200);
  const items = logsQuery.data?.items ?? [];
  const isColdLoading = enabled && logsQuery.isLoading && !logsQuery.data;

  const toggleExpand = (key: string) => {
    setExpandedRowKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section className="surface-card relative overflow-hidden">
      <TopLoadingBar active={enabled && logsQuery.isFetching} />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] px-5 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold">实时结构化日志观测</h2>
            <span className="num-tabular rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
              已扫描 {logsQuery.data?.total_scanned ?? 0} 条 · 命中 {items.length} 条
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            {preset === "core"
              ? "当前已过滤常规 http.request 探活日志，重点呈现同步进度、上游重试、熔断切换与慢请求异常。"
              : preset === "error"
                ? "仅展示持久化到 error.jsonl 的 WARNING / ERROR 级日志。"
                : "展示 app.jsonl 全量原始日志流（含常规接口请求）。"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            options={PRESET_OPTIONS}
            value={preset}
            onChange={setPreset}
          />
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] px-2.5 py-1 text-[11px] font-medium transition-colors",
              autoRefresh
                ? "bg-[var(--surface-muted)] text-[var(--text-primary)]"
                : "bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
            title={autoRefresh ? "每 5 秒自动拉取最新日志，点击暂停" : "已暂停自动刷新，点击恢复"}
          >
            {autoRefresh ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{autoRefresh ? "自动刷新" : "已暂停"}</span>
          </button>
          <button
            type="button"
            onClick={() => void logsQuery.refetch()}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className={cn("h-3 w-3", logsQuery.isFetching && "animate-spin")} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      {/* 分类胶囊 + 关键字/trace_id 检索栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_OPTIONS.map((opt) => {
            const active = category === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setCategory(opt.value)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  active
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                    : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="过滤代码 / 事件 / trace_id..."
            className="w-48 bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] sm:w-56"
          />
          {showSearchSpinner ? <InlineSpinner className="h-3 w-3" /> : null}
          {searchInput ? (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              aria-label="清空日志过滤"
              className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>

      {/* 日志正文流 */}
      <div className="max-h-[420px] overflow-y-auto p-3">
        {!enabled ? (
          <p className="py-8 text-center text-xs text-[var(--text-muted)]">
            连接后端服务后即可实时检索结构化运行日志。
          </p>
        ) : isColdLoading ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <ShimmerBlock key={idx} className="h-8 w-full rounded-lg" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-xs text-[var(--text-muted)]">
            当前筛选条件下暂无匹配日志（可切换日志级别或清空关键字）。
          </p>
        ) : (
          <div
            className={cn(
              "space-y-1 transition-opacity duration-150",
              logsQuery.isFetching && !isColdLoading && "opacity-75",
            )}
          >
            {items.map((entry, idx) => {
              const rowKey = `${entry.ts}_${entry.trace_id}_${entry.event}_${idx}`;
              const fieldCount = Object.keys(entry.fields ?? {}).length;
              const isExpanded = Boolean(expandedRowKeys[rowKey]);

              return (
                <div
                  key={rowKey}
                  className="rounded-lg border border-transparent px-2.5 py-1.5 text-xs transition-colors hover:border-[var(--hairline)] hover:bg-[var(--surface-muted)]/45"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-code num-tabular shrink-0 text-[11px] text-[var(--text-muted)]">
                      {formatLogTime(entry.ts)}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                        getLevelBadgeClass(entry.level),
                      )}
                    >
                      {entry.level}
                    </span>
                    <span className="font-mono-code shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {entry.event}
                    </span>
                    {entry.trace_id && entry.trace_id !== "-" ? (
                      <button
                        type="button"
                        onClick={() => setSearchInput(entry.trace_id)}
                        title="点击按此 trace_id 追踪整条请求链路"
                        className="font-mono-code shrink-0 rounded border border-[var(--hairline)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:border-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        {entry.trace_id}
                      </button>
                    ) : null}
                    <span className="min-w-0 flex-1 break-all text-[var(--text-primary)]">
                      {entry.msg}
                    </span>
                    {fieldCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => toggleExpand(rowKey)}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronRight className="h-3 w-3" />
                        )}
                        <span>fields ({fieldCount})</span>
                      </button>
                    ) : null}
                  </div>

                  {isExpanded && fieldCount > 0 ? (
                    <pre className="font-mono-code mt-1.5 overflow-x-auto rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)]/70 p-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {formatFieldsJson(entry)}
                    </pre>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
