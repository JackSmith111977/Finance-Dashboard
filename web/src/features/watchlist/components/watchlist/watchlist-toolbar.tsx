"use client";

import { Filter, LayoutGrid, Plus, RefreshCw, Table2 } from "lucide-react";
import { useState } from "react";

import { isCnMarketTradingSession } from "@/lib/api/cache-policy";
import { cn } from "@/lib/utils";

import {
  buildWatchlistRow,
  findAssetSeed,
  type UserAssetMeta,
  type WatchlistGroup,
} from "../../mock-data";
import { WatchlistColumnMenu } from "./watchlist-column-menu";
import type { WatchlistColumnDef } from "./watchlist-columns";

interface WatchlistToolbarProps {
  groups: WatchlistGroup[];
  activeGroupId: number | null;
  totalUniqueWatched: number;
  userAssetMeta: Record<string, UserAssetMeta>;
  intradayPollingEnabled: boolean;
  filterOpen: boolean;
  hasActiveFilters: boolean;
  orderedColumnDefs: WatchlistColumnDef[];
  enabledWatchlistColumns: string[];
  fittedColumnsCount: number;
  fittedColumnIdSet: Set<string>;
  enabledPriorityMap: Map<string, number>;
  asOfDate?: string | null;
  isRefreshing?: boolean;
  viewMode: "table" | "heatmap";
  onChangeViewMode: (next: "table" | "heatmap") => void;
  onSelectGroup: (groupId: number | null) => void;
  onCreateGroup: (name: string) => void;
  onTogglePolling: (enabled: boolean) => void;
  onRefresh?: () => void;
  onToggleFilterOpen: () => void;
  onToggleColumn: (colId: string) => void;
  onReorderColumns: (sourceId: string, targetId: string) => void;
  onResetColumns: () => void;
}

/**
 * 自选工作台顶部工具条（分组 Tab、新建分组、刷新/筛选及列优先级菜单）。
 */
export function WatchlistToolbar({
  groups,
  activeGroupId,
  totalUniqueWatched,
  userAssetMeta,
  intradayPollingEnabled,
  filterOpen,
  hasActiveFilters,
  orderedColumnDefs,
  enabledWatchlistColumns,
  fittedColumnsCount,
  fittedColumnIdSet,
  enabledPriorityMap,
  asOfDate,
  isRefreshing = false,
  viewMode,
  onChangeViewMode,
  onSelectGroup,
  onCreateGroup,
  onTogglePolling,
  onRefresh,
  onToggleFilterOpen,
  onToggleColumn,
  onReorderColumns,
  onResetColumns,
}: WatchlistToolbarProps) {
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const isTradingSession = isCnMarketTradingSession();
  const shortAsOf = asOfDate ? asOfDate.slice(5) : "--";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-[var(--radius-card)] border-b border-[var(--hairline)] px-4 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSelectGroup(null)}
          style={{ borderRadius: "var(--radius-control)" }}
          className={cn(
            "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors",
            activeGroupId === null
              ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[var(--shadow-s)]"
              : "bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
          )}
        >
          <span>全部自选</span>
          <span className="num-tabular opacity-75">{totalUniqueWatched}</span>
        </button>

        {groups.map((group) => {
          const active = activeGroupId === group.id;
          const alertCount = group.asset_ids.reduce((acc, aid) => {
            const s = findAssetSeed(aid);
            if (!s) return acc;
            return (
              acc + (buildWatchlistRow(s, userAssetMeta[aid]).triggered_alerts.length > 0 ? 1 : 0)
            );
          }, 0);

          return (
            <button
              key={group.id}
              type="button"
              onClick={() => onSelectGroup(group.id)}
              style={{ borderRadius: "var(--radius-control)" }}
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[var(--shadow-s)]"
                  : "bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              <span>{group.name}</span>
              <span className="num-tabular opacity-75">
                {group.item_count ?? group.asset_ids.length}
              </span>
              {alertCount > 0 ? (
                <span
                  title={`${alertCount} 只触发提醒`}
                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                />
              ) : null}
            </button>
          );
        })}

        {creatingGroup ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newGroupName.trim()) {
                onCreateGroup(newGroupName);
                setNewGroupName("");
                setCreatingGroup(false);
              }
            }}
            className="inline-flex items-center gap-1"
          >
            <input
              autoFocus
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="分组名称"
              className="w-28 rounded-full border border-[var(--accent)] bg-[var(--surface)] px-3 py-1 text-xs outline-none"
            />
            <button
              type="submit"
              className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-foreground)]"
            >
              确定
            </button>
            <button
              type="button"
              onClick={() => setCreatingGroup(false)}
              className="px-1.5 text-xs text-[var(--text-muted)]"
            >
              取消
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreatingGroup(true)}
            style={{ borderRadius: "var(--radius-control)" }}
            className="inline-flex items-center gap-1 border border-dashed border-[var(--hairline)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建分组</span>
          </button>
        )}
      </div>

      <div className="relative flex flex-wrap items-center gap-2 text-xs">
        <div className="inline-flex items-center rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] p-0.5">
          <button
            type="button"
            onClick={() => onChangeViewMode("table")}
            title="表格视图"
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
              viewMode === "table"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            <Table2 className="h-3 w-3" />
            <span>表格</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode("heatmap")}
            title="热力图视图"
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
              viewMode === "heatmap"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            <LayoutGrid className="h-3 w-3" />
            <span>热力图</span>
          </button>
        </div>

        <span className="hidden items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] sm:inline-flex">
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              isTradingSession ? "bg-emerald-500" : "bg-[var(--text-muted)]",
            )}
          />
          {isTradingSession ? "盘中交易" : `已收盘 · ${shortAsOf}`}
        </span>

        <label className="hidden cursor-pointer items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] lg:inline-flex">
          <input
            type="checkbox"
            checked={intradayPollingEnabled}
            onChange={(e) => onTogglePolling(e.target.checked)}
          />
          <span>60s 轮询</span>
        </label>

        <button
          type="button"
          onClick={() => onRefresh?.()}
          disabled={isRefreshing}
          title="穿透缓存手动刷新大盘、自选与分组数据"
          className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-60"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
          <span className="hidden sm:inline">刷新</span>
        </button>

        <button
          type="button"
          onClick={onToggleFilterOpen}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
            filterOpen || hasActiveFilters
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
              : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
          )}
        >
          <Filter className="h-3.5 w-3.5" />
          <span>筛选</span>
        </button>

        <WatchlistColumnMenu
          orderedColumnDefs={orderedColumnDefs}
          enabledWatchlistColumns={enabledWatchlistColumns}
          fittedColumnsCount={fittedColumnsCount}
          fittedColumnIdSet={fittedColumnIdSet}
          enabledPriorityMap={enabledPriorityMap}
          onToggleColumn={onToggleColumn}
          onReorderColumns={onReorderColumns}
          onResetColumns={onResetColumns}
        />
      </div>
    </div>
  );
}
