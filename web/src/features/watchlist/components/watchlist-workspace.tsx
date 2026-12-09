"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  buildWatchlistRow,
  findAssetSeed,
  getAssetIntradaySparkline,
  type AssetTag,
  type CompareOp,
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
import { WatchlistTable } from "./watchlist/watchlist-table";
import { WatchlistToolbar } from "./watchlist/watchlist-toolbar";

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
 * 自选观测工作台（页面 1 编排壳：大盘双行卡 + 分组筛选列排工具条 + 自适应自选表）。
 */
export function WatchlistWorkspace() {
  const router = useRouter();
  const {
    groups,
    activeGroupId,
    userAssetMeta,
    watchlistColumnOrder,
    enabledWatchlistColumns,
    intradayPollingEnabled,
    setActiveGroupId,
    setIntradayPollingEnabled,
    toggleWatchlistColumn,
    reorderWatchlistColumns,
    resetWatchlistColumns,
    createGroup,
    toggleAssetInGroup,
    removeAssetFromAllGroups,
    updateAssetMeta,
  } = useWatchlistDemoStore();

  const tableCardRef = useRef<HTMLElement | null>(null);
  const [tableContainerWidth, setTableContainerWidth] = useState<number | null>(null);

  const [filterOpen, setFilterOpen] = useState(false);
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

  const baseRows = useMemo(() => {
    const assetIds =
      activeGroupId === null
        ? Array.from(new Set(groups.flatMap((g) => g.asset_ids)))
        : (groups.find((g) => g.id === activeGroupId)?.asset_ids ?? []);

    return assetIds
      .map((id) => findAssetSeed(id))
      .filter((seed): seed is NonNullable<typeof seed> => Boolean(seed))
      .map((seed) => ({
        row: buildWatchlistRow(seed, userAssetMeta[seed.asset.asset_id]),
        sparkline: getAssetIntradaySparkline(seed),
      }));
  }, [activeGroupId, groups, userAssetMeta]);

  const allAvailableTags = useMemo(() => {
    const map = new Map<string, AssetTag>();
    baseRows.forEach(({ row }) =>
      row.meta.tags.forEach((tag) => {
        if (!map.has(tag.label)) {
          map.set(tag.label, tag);
        }
      }),
    );
    return Array.from(map.values());
  }, [baseRows]);

  const filteredRows = useMemo(() => {
    const passed = baseRows.filter(({ row }) => {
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
  }, [baseRows, conditions, onlyAlerts, selectedTags, sortBy, sortOrder, typeFilter]);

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

  const drawerSeed = drawerAssetId ? findAssetSeed(drawerAssetId) : undefined;
  const drawerRow = drawerSeed
    ? buildWatchlistRow(drawerSeed, userAssetMeta[drawerSeed.asset.asset_id])
    : null;

  const alertPopoverRow = alertPopover
    ? (baseRows.find((r) => r.row.asset.asset_id === alertPopover.assetId)?.row ?? null)
    : null;

  const totalUniqueWatched = useMemo(
    () => new Set(groups.flatMap((g) => g.asset_ids)).size,
    [groups],
  );

  return (
    <div className="space-y-4">
      <MarketOverviewStrip />

      <section ref={tableCardRef} className="surface-card relative w-full">
        <WatchlistToolbar
          groups={groups}
          activeGroupId={activeGroupId}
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
          onSelectGroup={setActiveGroupId}
          onCreateGroup={createGroup}
          onTogglePolling={setIntradayPollingEnabled}
          onToggleFilterOpen={() => setFilterOpen((v) => !v)}
          onToggleColumn={toggleWatchlistColumn}
          onReorderColumns={reorderWatchlistColumns}
          onResetColumns={resetWatchlistColumns}
        />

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

        <WatchlistTable
          rows={filteredRows}
          fittedColumns={fittedColumns}
          enabledColumnsCount={orderedEnabledColumns.length}
          sortBy={sortBy}
          sortOrder={sortOrder}
          activeGroupId={activeGroupId}
          alertPopover={alertPopover}
          onToggleSort={toggleSort}
          onToggleAlertPopover={setAlertPopover}
          onOpenMetaDrawer={setDrawerAssetId}
          onRemoveAsset={(assetId) => {
            if (activeGroupId !== null) {
              toggleAssetInGroup(activeGroupId, assetId);
            } else {
              removeAssetFromAllGroups(assetId);
            }
          }}
        />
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
        onSave={updateAssetMeta}
      />
    </div>
  );
}
