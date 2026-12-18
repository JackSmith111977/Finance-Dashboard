"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { SyncStatusPill, TopLoadingBar } from "@/components/ui/loading-feedback";
import { ApiError } from "@/lib/api/client";

import {
  adaptWatchlistGroup,
  adaptWatchlistQueryResponse,
  serializeAlertRulesForApi,
} from "../api/adapters";
import {
  useBackendAvailability,
  useCreateWatchlistMutation,
  useRemoveWatchlistItemMutation,
  useUpdateAssetMetaMutation,
  useWatchlistQuery,
  useWatchlistsQuery,
} from "../api/hooks";
import {
  buildWatchlistRow,
  findAssetSeed,
  getAssetIntradaySparkline,
  type AssetTag,
  type CompareOp,
  type UserAssetMeta,
} from "../mock-data";
import { useWatchlistDemoStore } from "../use-watchlist-demo-store";
import { AssetMetaDrawer } from "./asset-meta-drawer";
import { MarketOverviewStrip } from "./watchlist/market-overview-card";
import {
  type AlertPopoverState,
  TriggeredAlertsPopover,
} from "./watchlist/triggered-alerts-popover";
import {
  getRowSortNumeric,
  WATCHLIST_COLUMN_DEFS,
  type WatchlistColumnDef,
} from "./watchlist/watchlist-columns";
import {
  type ScreenerCondition,
  type TypeFilter,
  WatchlistFilterBar,
} from "./watchlist/watchlist-filter-bar";
import { WatchlistHeatmap } from "./watchlist/watchlist-heatmap";
import { WatchlistTable } from "./watchlist/watchlist-table";
import { WatchlistToolbar } from "./watchlist/watchlist-toolbar";

const BASE_NON_METRIC_COLUMN_IDS = new Set([
  "sparkline",
  "close",
  "change_pct",
  "amount",
  "pe_ttm",
]);

function compareValues(actual: number, op: CompareOp, threshold: number): boolean {
  switch (op) {
    case "<=":
      return actual <= threshold;
    case ">=":
      return actual >= threshold;
    case "<":
      return actual < threshold;
    case ">":
      return actual > threshold;
  }
}

/**
 * 自选观测工作台（支持后端实时 REST 联调并在离线/未初始化时自动回退本地演示模式）。
 */
export function WatchlistWorkspace() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    groups: demoGroups,
    activeGroupId: demoActiveGroupId,
    userAssetMeta,
    watchlistColumnOrder,
    enabledWatchlistColumns,
    intradayPollingEnabled,
    setActiveGroupId: setDemoActiveGroupId,
    setIntradayPollingEnabled,
    setDetailSwitcherGroupId,
    toggleWatchlistColumn,
    reorderWatchlistColumns,
    resetWatchlistColumns,
    createGroup: createDemoGroup,
    toggleAssetInGroup,
    removeAssetFromAllGroups,
    updateAssetMeta: updateDemoAssetMeta,
  } = useWatchlistDemoStore();

  const { isLiveApi } = useBackendAvailability();
  const liveGroupsQuery = useWatchlistsQuery(isLiveApi);
  const createWatchlistMutation = useCreateWatchlistMutation();
  const removeWatchlistItemMutation = useRemoveWatchlistItemMutation();
  const updateAssetMetaMutation = useUpdateAssetMetaMutation();

  const tableCardRef = useRef<HTMLElement | null>(null);
  const [tableContainerWidth, setTableContainerWidth] = useState<number | null>(null);
  const [liveActiveGroupId, setLiveActiveGroupId] = useState<number | null | undefined>(undefined);
  const [actionError, setActionError] = useState<string | null>(null);

  const [filterOpen, setFilterOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "heatmap">("table");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [conditions, setConditions] = useState<ScreenerCondition[]>([]);

  const [sortBy, setSortBy] = useState<string>("manual");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const [drawerAssetId, setDrawerAssetId] = useState<string | null>(null);
  const [alertPopover, setAlertPopover] = useState<AlertPopoverState | null>(null);

  useEffect(() => {
    const el = tableCardRef.current;
    if (!el) return;
    const measure = () => setTableContainerWidth(el.clientWidth);
    const rafId = window.requestAnimationFrame(measure);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, []);

  const liveGroups = useMemo(() => {
    if (!isLiveApi || !liveGroupsQuery.data) return [];
    return (liveGroupsQuery.data.items ?? []).map((g) => ({
      ...adaptWatchlistGroup(g),
      item_count: g.item_count ?? 0,
    }));
  }, [isLiveApi, liveGroupsQuery.data]);

  const groups = isLiveApi ? liveGroups : demoGroups;

  const resolvedActiveGroupId = useMemo<number | null>(() => {
    if (!isLiveApi) return demoActiveGroupId;
    if (liveActiveGroupId === null) return null;
    if (liveActiveGroupId !== undefined && liveGroups.some((g) => g.id === liveActiveGroupId)) {
      return liveActiveGroupId;
    }
    return liveGroups.find((g) => g.is_default)?.id ?? liveGroups[0]?.id ?? null;
  }, [demoActiveGroupId, isLiveApi, liveActiveGroupId, liveGroups]);

  const orderedColumnDefs = useMemo(
    () =>
      watchlistColumnOrder
        .map((id) => WATCHLIST_COLUMN_DEFS[id])
        .filter((col): col is WatchlistColumnDef => Boolean(col)),
    [watchlistColumnOrder],
  );

  const orderedEnabledColumns = useMemo(
    () => orderedColumnDefs.filter((col) => enabledWatchlistColumns.includes(col.id)),
    [enabledWatchlistColumns, orderedColumnDefs],
  );

  const fittedColumns = useMemo(() => {
    if (orderedEnabledColumns.length === 0) return [];
    if (tableContainerWidth === null) {
      return orderedEnabledColumns.slice(0, 6);
    }
    const fixedReserved = tableContainerWidth < 640 ? 250 : 300;
    const budget = Math.max(96, tableContainerWidth - fixedReserved);
    const fitted: WatchlistColumnDef[] = [];
    let used = 0;
    for (const col of orderedEnabledColumns) {
      if (fitted.length === 0 || used + col.minWidth <= budget) {
        fitted.push(col);
        used += col.minWidth;
      } else {
        break;
      }
    }
    return fitted;
  }, [orderedEnabledColumns, tableContainerWidth]);

  const fittedColumnIdSet = useMemo(
    () => new Set(fittedColumns.map((col) => col.id)),
    [fittedColumns],
  );

  const enabledPriorityMap = useMemo(() => {
    const map = new Map<string, number>();
    orderedEnabledColumns.forEach((col, index) => {
      map.set(col.id, index + 1);
    });
    return map;
  }, [orderedEnabledColumns]);

  const liveQueryPayload = useMemo(() => {
    const metrics = orderedEnabledColumns
      .map((c) => c.id)
      .filter((id) => !BASE_NON_METRIC_COLUMN_IDS.has(id));
    const filters = conditions
      .filter((c) => c.value.trim() !== "" && !Number.isNaN(Number(c.value)))
      .map((c) => ({ metric: c.metric, op: c.op, value: c.value.trim() }));

    return {
      watchlist_id: resolvedActiveGroupId,
      asset_types: typeFilter === "ALL" ? undefined : [typeFilter],
      tags: selectedTags.length > 0 ? selectedTags : undefined,
      only_triggered_alerts: onlyAlerts,
      metrics,
      filters,
      sort_by: sortBy === "manual" ? "sort_order" : sortBy,
      sort_order: sortOrder,
      include_intraday: true,
    };
  }, [
    conditions,
    onlyAlerts,
    orderedEnabledColumns,
    resolvedActiveGroupId,
    selectedTags,
    sortBy,
    sortOrder,
    typeFilter,
  ]);

  const liveWatchlistQuery = useWatchlistQuery(liveQueryPayload, {
    enabled: isLiveApi,
    refetchInterval: intradayPollingEnabled ? 60_000 : false,
  });

  const adaptedLiveResult = useMemo(() => {
    if (!isLiveApi || !liveWatchlistQuery.data) return null;
    return adaptWatchlistQueryResponse(liveWatchlistQuery.data);
  }, [isLiveApi, liveWatchlistQuery.data]);

  const demoBaseRows = useMemo(() => {
    if (isLiveApi) return [];
    const assetIds =
      demoActiveGroupId === null
        ? Array.from(new Set(demoGroups.flatMap((g) => g.asset_ids)))
        : (demoGroups.find((g) => g.id === demoActiveGroupId)?.asset_ids ?? []);

    return assetIds
      .map((id) => findAssetSeed(id))
      .filter((seed): seed is NonNullable<typeof seed> => Boolean(seed))
      .map((seed) => ({
        row: buildWatchlistRow(seed, userAssetMeta[seed.asset.asset_id]),
        sparkline: getAssetIntradaySparkline(seed),
        hasQuote: true,
        isSparklineLoading: false,
      }));
  }, [demoActiveGroupId, demoGroups, isLiveApi, userAssetMeta]);

  const demoFilteredRows = useMemo(() => {
    if (isLiveApi) return [];
    const passed = demoBaseRows.filter(({ row }) => {
      if (typeFilter !== "ALL" && row.asset.asset_type !== typeFilter) return false;
      if (onlyAlerts && row.triggered_alerts.length === 0) return false;
      if (selectedTags.length > 0 && !row.meta.tags.some((t) => selectedTags.includes(t.label))) {
        return false;
      }
      for (const cond of conditions) {
        if (!cond.value.trim()) continue;
        const threshold = Number(cond.value);
        if (Number.isNaN(threshold)) continue;
        const actualStr = row.metrics[cond.metric]?.value ?? null;
        if (actualStr === null) return false;
        if (!compareValues(Number(actualStr), cond.op, threshold)) return false;
      }
      return true;
    });

    if (sortBy === "manual") return passed;

    return [...passed].sort((a, b) => {
      const av = getRowSortNumeric(a.row, sortBy);
      const bv = getRowSortNumeric(b.row, sortBy);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortOrder === "asc" ? av - bv : bv - av;
    });
  }, [
    conditions,
    demoBaseRows,
    isLiveApi,
    onlyAlerts,
    selectedTags,
    sortBy,
    sortOrder,
    typeFilter,
  ]);

  const filteredRows = useMemo(
    () => (isLiveApi ? (adaptedLiveResult?.rows ?? []) : demoFilteredRows),
    [adaptedLiveResult?.rows, demoFilteredRows, isLiveApi],
  );

  const allAvailableTags = useMemo(() => {
    const map = new Map<string, AssetTag>();
    const sourceRows = isLiveApi ? filteredRows : demoBaseRows;
    sourceRows.forEach(({ row }) =>
      row.meta.tags.forEach((tag) => {
        if (!map.has(tag.label)) {
          map.set(tag.label, tag);
        }
      }),
    );
    return Array.from(map.values());
  }, [demoBaseRows, filteredRows, isLiveApi]);

  const toggleSort = (colKey: string) => {
    if (sortBy !== colKey) {
      setSortBy(colKey);
      setSortOrder(colKey === "buy_gap_pct" ? "asc" : "desc");
    } else if (sortOrder === "desc") {
      setSortOrder("asc");
    } else {
      setSortBy("manual");
    }
  };

  const drawerRow = useMemo(() => {
    if (!drawerAssetId) return null;
    const found = filteredRows.find((r) => r.row.asset.asset_id === drawerAssetId)?.row;
    if (found) return found;
    if (isLiveApi) return null;
    const seed = findAssetSeed(drawerAssetId);
    return seed ? buildWatchlistRow(seed, userAssetMeta[seed.asset.asset_id]) : null;
  }, [drawerAssetId, filteredRows, isLiveApi, userAssetMeta]);

  const alertPopoverRow = alertPopover
    ? (filteredRows.find((r) => r.row.asset.asset_id === alertPopover.assetId)?.row ?? null)
    : null;

  const totalUniqueWatched = useMemo(() => {
    if (!isLiveApi) {
      return new Set(demoGroups.flatMap((g) => g.asset_ids)).size;
    }
    if (resolvedActiveGroupId === null) {
      return filteredRows.length;
    }
    return liveGroups.reduce((acc, g) => acc + (g.item_count ?? 0), 0);
  }, [demoGroups, filteredRows.length, isLiveApi, liveGroups, resolvedActiveGroupId]);

  const handleCreateGroup = async (name: string) => {
    setActionError(null);
    if (!isLiveApi) {
      createDemoGroup(name);
      return;
    }
    try {
      const created = await createWatchlistMutation.mutateAsync({ name: name.trim() });
      setLiveActiveGroupId(created.id);
      setDetailSwitcherGroupId(created.id);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.formatWithTrace() : "新建分组失败");
    }
  };

  const handleRemoveAsset = async (assetId: string) => {
    setActionError(null);
    if (!isLiveApi) {
      if (demoActiveGroupId !== null) {
        toggleAssetInGroup(demoActiveGroupId, assetId);
      } else {
        removeAssetFromAllGroups(assetId);
      }
      return;
    }
    try {
      const targetGroupIds =
        resolvedActiveGroupId !== null ? [resolvedActiveGroupId] : liveGroups.map((g) => g.id);
      await Promise.all(
        targetGroupIds.map((gid) =>
          removeWatchlistItemMutation.mutateAsync({ watchlistId: gid, assetId }),
        ),
      );
    } catch (err) {
      setActionError(err instanceof ApiError ? err.formatWithTrace() : "移出标的失败");
    }
  };

  const handleSaveMeta = async (assetId: string, nextMeta: UserAssetMeta) => {
    setActionError(null);
    if (!isLiveApi) {
      updateDemoAssetMeta(assetId, nextMeta);
      return;
    }
    try {
      await updateAssetMetaMutation.mutateAsync({
        assetId,
        body: {
          tags: nextMeta.tags,
          note: nextMeta.note,
          target_buy_price: nextMeta.target_buy_price || null,
          target_sell_price: nextMeta.target_sell_price || null,
          alert_rules: serializeAlertRulesForApi(nextMeta.alert_rules),
        },
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.formatWithTrace() : "保存观测设定失败");
    }
  };

  const isWatchlistColdLoading =
    isLiveApi &&
    (liveWatchlistQuery.isLoading || (liveGroupsQuery.isLoading && !liveGroupsQuery.data));
  const isWatchlistSyncing = isLiveApi && adaptedLiveResult?.freshness.sync_status === "SYNCING";
  const isWatchlistFetching =
    isLiveApi && (liveWatchlistQuery.isFetching || liveGroupsQuery.isFetching);

  return (
    <div className="space-y-4">
      <MarketOverviewStrip />

      <section ref={tableCardRef} className="surface-card relative w-full">
        <TopLoadingBar active={isWatchlistFetching || isWatchlistSyncing} />

        <WatchlistToolbar
          groups={groups}
          activeGroupId={resolvedActiveGroupId}
          totalUniqueWatched={totalUniqueWatched}
          userAssetMeta={userAssetMeta}
          intradayPollingEnabled={intradayPollingEnabled}
          filterOpen={filterOpen}
          hasActiveFilters={
            onlyAlerts || typeFilter !== "ALL" || selectedTags.length > 0 || conditions.length > 0
          }
          orderedColumnDefs={orderedColumnDefs}
          enabledWatchlistColumns={enabledWatchlistColumns}
          fittedColumnsCount={fittedColumns.length}
          fittedColumnIdSet={fittedColumnIdSet}
          enabledPriorityMap={enabledPriorityMap}
          asOfDate={adaptedLiveResult?.freshness.as_of ?? null}
          isRefreshing={isWatchlistFetching}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          onSelectGroup={(gid) => {
            if (isLiveApi) setLiveActiveGroupId(gid);
            else setDemoActiveGroupId(gid);
            setDetailSwitcherGroupId(gid);
          }}
          onCreateGroup={(name) => {
            void handleCreateGroup(name);
          }}
          onTogglePolling={setIntradayPollingEnabled}
          onRefresh={() => {
            if (!isLiveApi) return;
            void Promise.all([
              queryClient.invalidateQueries({ queryKey: ["watchlist-query"] }),
              queryClient.invalidateQueries({ queryKey: ["market-overview"] }),
              queryClient.invalidateQueries({ queryKey: ["watchlists"] }),
            ]);
          }}
          onToggleFilterOpen={() => setFilterOpen((v) => !v)}
          onToggleColumn={toggleWatchlistColumn}
          onReorderColumns={reorderWatchlistColumns}
          onResetColumns={resetWatchlistColumns}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-4 py-1.5 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <span
              className={
                isLiveApi
                  ? "inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"
                  : "inline-block h-1.5 w-1.5 rounded-full bg-amber-500"
              }
            />
            <span>
              {isLiveApi
                ? `后端实时联调${adaptedLiveResult?.freshness.as_of ? ` · 截至 ${adaptedLiveResult.freshness.as_of}` : ""}`
                : "离线演示模式（未检测到可用 PostgreSQL / API，操作暂存本地会话）"}
            </span>
          </div>
          {actionError ? (
            <span className="font-medium text-rose-600 dark:text-rose-400">{actionError}</span>
          ) : isWatchlistFetching || isWatchlistSyncing ? (
            <SyncStatusPill label={isWatchlistSyncing ? "正在更新实时行情与分时" : "同步行情中"} />
          ) : null}
        </div>

        {filterOpen ? (
          <WatchlistFilterBar
            onlyAlerts={onlyAlerts}
            typeFilter={typeFilter}
            selectedTags={selectedTags}
            allAvailableTags={allAvailableTags}
            conditions={conditions}
            onToggleOnlyAlerts={() => setOnlyAlerts((v) => !v)}
            onChangeTypeFilter={setTypeFilter}
            onToggleTag={(label) =>
              setSelectedTags((prev) =>
                prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label],
              )
            }
            onAddCondition={() =>
              setConditions((prev) => [
                ...prev,
                {
                  id: `c_${prev.length + 1}_${conditions.length}`,
                  metric: "pe_ttm_pct_5y",
                  op: "<=",
                  value: "0.20",
                },
              ])
            }
            onUpdateCondition={(idx, patch) =>
              setConditions((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)))
            }
            onRemoveCondition={(idx) => setConditions((prev) => prev.filter((_, i) => i !== idx))}
            onClearAll={() => {
              setTypeFilter("ALL");
              setOnlyAlerts(false);
              setSelectedTags([]);
              setConditions([]);
            }}
          />
        ) : null}

        {viewMode === "heatmap" ? (
          <WatchlistHeatmap
            rows={filteredRows}
            groups={groups}
            activeGroupId={resolvedActiveGroupId}
            isLoading={isWatchlistColdLoading}
            onSelectAsset={(assetId) => router.push(`/asset/${encodeURIComponent(assetId)}`)}
          />
        ) : (
          <WatchlistTable
            rows={filteredRows}
            fittedColumns={fittedColumns}
            enabledColumnsCount={orderedEnabledColumns.length}
            sortBy={sortBy}
            sortOrder={sortOrder}
            activeGroupId={resolvedActiveGroupId}
            alertPopover={alertPopover}
            isLoading={isWatchlistColdLoading}
            isFetching={isWatchlistFetching}
            isSyncing={isWatchlistSyncing}
            sparklineTotalSlots={isLiveApi ? 241 : undefined}
            onToggleSort={toggleSort}
            onToggleAlertPopover={setAlertPopover}
            onOpenMetaDrawer={setDrawerAssetId}
            onRemoveAsset={(assetId) => {
              void handleRemoveAsset(assetId);
            }}
          />
        )}
      </section>

      {alertPopover && alertPopoverRow ? (
        <TriggeredAlertsPopover
          popover={alertPopover}
          targetRow={alertPopoverRow}
          onClose={() => setAlertPopover(null)}
          onEditMeta={(id) => {
            setAlertPopover(null);
            setDrawerAssetId(id);
          }}
          onViewDetail={(id) => {
            setAlertPopover(null);
            router.push(`/asset/${encodeURIComponent(id)}`);
          }}
        />
      ) : null}

      <AssetMetaDrawer
        open={Boolean(drawerAssetId && drawerRow)}
        asset={drawerRow?.asset ?? null}
        quote={drawerRow?.quote ?? null}
        meta={drawerRow?.meta ?? null}
        onClose={() => setDrawerAssetId(null)}
        onSave={(id, nextMeta) => {
          void handleSaveMeta(id, nextMeta);
        }}
      />
    </div>
  );
}
