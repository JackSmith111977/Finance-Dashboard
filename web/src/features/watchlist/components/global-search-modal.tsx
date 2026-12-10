"use client";

import { ArrowRight, Check, Plus, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  InlineSpinner,
  ShimmerBlock,
  TopLoadingBar,
  useDelayedLoading,
} from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { adaptAssetSummary, adaptWatchlistGroup } from "../api/adapters";
import {
  useAssetDetailQuery,
  useBackendAvailability,
  useInfiniteAssetSearchQuery,
  useSetAssetGroupsMutation,
  useWatchlistsQuery,
} from "../api/hooks";
import {
  formatAssetPrice,
  formatSignedPct,
  getAssetTypeLabel,
  getDeltaBadgeClass,
} from "../format";
import {
  DEMO_ASSET_SEEDS,
  type AssetSummary,
  type AssetType,
  type DailyQuoteSnapshot,
} from "../mock-data";
import { useWatchlistDemoStore } from "../use-watchlist-demo-store";

type SearchTypeFilter = "ALL" | AssetType;

interface SearchCandidate {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot | null;
  inAnyWatchlist: boolean;
  inDefaultWatchlist: boolean;
}

const TYPE_FILTER_OPTIONS: SegmentedOption<SearchTypeFilter>[] = [
  { value: "ALL", label: "全部" },
  { value: "STOCK", label: "股票" },
  { value: "ETF", label: "ETF" },
  { value: "INDEX", label: "指数" },
];

const ROW_HEIGHT_PX = 48;
const VIEWPORT_HEIGHT_PX = 336;
const OVERSCAN_ROWS = 6;
const LOAD_MORE_THRESHOLD_PX = 240;
const PAGE_SIZE = 60;

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

function GlobalSearchBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const demoGroups = useWatchlistDemoStore((s) => s.groups);
  const setDemoAssetGroups = useWatchlistDemoStore((s) => s.setAssetGroups);

  const { isLiveApi } = useBackendAvailability();
  const liveGroupsQuery = useWatchlistsQuery(isLiveApi);
  const setAssetGroupsMutation = useSetAssetGroupsMutation();

  const listViewportRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter>("ALL");
  const [scrollTop, setScrollTop] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pickingAssetId, setPickingAssetId] = useState<string | null>(null);
  const [draftOverrideIds, setDraftOverrideIds] = useState<number[] | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const liveSearchQuery = useInfiniteAssetSearchQuery(
    debouncedQuery,
    typeFilter,
    isLiveApi,
    PAGE_SIZE,
  );

  const pickingDetailQuery = useAssetDetailQuery(
    pickingAssetId ?? "",
    "5Y",
    isLiveApi && Boolean(pickingAssetId),
  );

  const groups = useMemo(() => {
    if (isLiveApi && liveGroupsQuery.data) {
      return (liveGroupsQuery.data.items ?? []).map((g) => adaptWatchlistGroup(g));
    }
    return demoGroups;
  }, [demoGroups, isLiveApi, liveGroupsQuery.data]);

  const assetGroupIdsMap = useMemo(() => {
    const map = new Map<string, number[]>();
    demoGroups.forEach((g) => {
      g.asset_ids.forEach((id) => {
        const list = map.get(id);
        if (list) list.push(g.id);
        else map.set(id, [g.id]);
      });
    });
    return map;
  }, [demoGroups]);

  const livePages = liveSearchQuery.data?.pages;
  const results = useMemo<SearchCandidate[]>(() => {
    if (isLiveApi) {
      const seen = new Set<string>();
      const flattened: SearchCandidate[] = [];
      for (const page of livePages ?? []) {
        for (const item of page.items ?? []) {
          if (seen.has(item.asset_id)) continue;
          seen.add(item.asset_id);
          flattened.push({
            asset: adaptAssetSummary(item),
            quote: null,
            inAnyWatchlist: item.in_any_watchlist ?? false,
            inDefaultWatchlist: item.in_default_watchlist ?? false,
          });
        }
      }
      return flattened;
    }

    const q = query.trim().toLowerCase();
    return DEMO_ASSET_SEEDS.filter((seed) => {
      if (typeFilter !== "ALL" && seed.asset.asset_type !== typeFilter) return false;
      if (!q) return true;
      return (
        seed.asset.symbol.toLowerCase().includes(q) ||
        seed.asset.name.toLowerCase().includes(q) ||
        seed.asset.pinyin.toLowerCase().includes(q)
      );
    }).map((seed) => {
      const gids = assetGroupIdsMap.get(seed.asset.asset_id) ?? [];
      return {
        asset: seed.asset,
        quote: seed.quote,
        inAnyWatchlist: gids.length > 0,
        inDefaultWatchlist: gids.includes(1),
      };
    });
  }, [assetGroupIdsMap, isLiveApi, livePages, query, typeFilter]);

  const totalCount = isLiveApi
    ? (livePages?.[livePages.length - 1]?.total ?? results.length)
    : results.length;
  const hasNextPage = isLiveApi && Boolean(liveSearchQuery.hasNextPage);
  const isFetchingNextPage = isLiveApi && liveSearchQuery.isFetchingNextPage;

  const safeIndex = Math.min(activeIndex, Math.max(0, results.length - 1));
  const totalHeight = results.length * ROW_HEIGHT_PX;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT_PX) - OVERSCAN_ROWS);
  const endIdx = Math.min(
    results.length,
    Math.ceil((scrollTop + VIEWPORT_HEIGHT_PX) / ROW_HEIGHT_PX) + OVERSCAN_ROWS,
  );
  const visibleSlice = results.slice(startIdx, endIdx);

  const resetScrollPosition = () => {
    setActiveIndex(0);
    setScrollTop(0);
    setPickingAssetId(null);
    setDraftOverrideIds(null);
    if (listViewportRef.current) {
      listViewportRef.current.scrollTop = 0;
    }
  };

  const ensureIndexInView = (nextIdx: number) => {
    const el = listViewportRef.current;
    if (!el) return;
    const itemTop = nextIdx * ROW_HEIGHT_PX;
    const itemBottom = itemTop + ROW_HEIGHT_PX;
    if (itemTop < el.scrollTop) {
      el.scrollTop = itemTop;
      setScrollTop(itemTop);
    } else if (itemBottom > el.scrollTop + el.clientHeight) {
      const nextTop = itemBottom - el.clientHeight;
      el.scrollTop = nextTop;
      setScrollTop(nextTop);
    }
  };

  const handleViewportScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    setScrollTop(el.scrollTop);
    if (
      hasNextPage &&
      !isFetchingNextPage &&
      el.scrollHeight - el.scrollTop - el.clientHeight <= LOAD_MORE_THRESHOLD_PX
    ) {
      void liveSearchQuery.fetchNextPage();
    }
  };

  const navigateToAsset = (assetId: string) => {
    onClose();
    router.push(`/asset/${encodeURIComponent(assetId)}`);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const nextIdx = Math.min(results.length - 1, safeIndex + 1);
      setActiveIndex(nextIdx);
      ensureIndexInView(nextIdx);
      if (hasNextPage && !isFetchingNextPage && nextIdx >= results.length - 6) {
        void liveSearchQuery.fetchNextPage();
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const nextIdx = Math.max(0, safeIndex - 1);
      setActiveIndex(nextIdx);
      ensureIndexInView(nextIdx);
    } else if (event.key === "Enter" && results[safeIndex]) {
      event.preventDefault();
      navigateToAsset(results[safeIndex].asset.asset_id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const pickingCandidate = pickingAssetId
    ? (results.find((r) => r.asset.asset_id === pickingAssetId) ?? null)
    : null;
  const liveCurrentPickingGroupIds = pickingDetailQuery.data?.watchlist_ids ?? [];
  const demoPickingIds = pickingCandidate
    ? (assetGroupIdsMap.get(pickingCandidate.asset.asset_id) ?? [])
    : [];
  const currentPickingIds = isLiveApi ? liveCurrentPickingGroupIds : demoPickingIds;
  const draftGroupIds = draftOverrideIds ?? currentPickingIds;
  const pickingInWatchlist = pickingCandidate
    ? isLiveApi
      ? pickingCandidate.inAnyWatchlist
      : demoPickingIds.length > 0
    : false;

  const toggleDraftGroup = (groupId: number) => {
    const next = draftGroupIds.includes(groupId)
      ? draftGroupIds.filter((id) => id !== groupId)
      : [...draftGroupIds, groupId];
    setDraftOverrideIds(next);
  };

  const handleSavePickingGroups = async () => {
    if (!pickingCandidate) return;
    setSaveError(null);
    if (!isLiveApi) {
      setDemoAssetGroups(pickingCandidate.asset.asset_id, draftGroupIds);
      setPickingAssetId(null);
      setDraftOverrideIds(null);
      return;
    }
    try {
      await setAssetGroupsMutation.mutateAsync({
        assetId: pickingCandidate.asset.asset_id,
        currentGroupIds: currentPickingIds,
        targetGroupIds: draftGroupIds,
      });
      setPickingAssetId(null);
      setDraftOverrideIds(null);
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.formatWithTrace() : "保存自选分组失败");
    }
  };

  const isSearchingLive = isLiveApi && liveSearchQuery.isFetching;
  const showDelayedSpinner = useDelayedLoading(isSearchingLive, 200);

  return (
    <div
      style={{
        borderRadius: "var(--radius-xl)",
        boxShadow: "var(--shadow-floating)",
      }}
      className="relative z-10 w-full max-w-xl overflow-hidden border border-[var(--hairline)] bg-[var(--surface-elevated)]"
    >
      <TopLoadingBar active={isSearchingLive} className="rounded-t-[var(--radius-xl)]" />

      <div className="flex items-center gap-3 border-b border-[var(--hairline)] px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
        <input
          autoFocus
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            resetScrollPosition();
          }}
          onKeyDown={handleKeyDown}
          placeholder="搜索代码 / 简称 / 拼音（如 600519、茅台、gzmt、510300）"
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
        />
        {showDelayedSpinner ? <InlineSpinner label="正在检索标的" /> : null}
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          aria-label="关闭搜索"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center justify-between border-b border-[var(--hairline)] bg-[var(--surface-muted)] px-4 py-2">
        <SegmentedControl
          size="sm"
          options={TYPE_FILTER_OPTIONS}
          value={typeFilter}
          onChange={(val) => {
            setTypeFilter(val);
            resetScrollPosition();
          }}
        />
        <span className="text-[11px] text-[var(--text-muted)]">↑↓ 选择 · Enter 直达详细页</span>
      </div>

      {saveError ? (
        <div className="border-b border-[var(--hairline)] bg-rose-500/10 px-4 py-1.5 text-[11px] text-rose-600 dark:text-rose-400">
          {saveError}
        </div>
      ) : null}

      {/* 定高虚拟滚动视口（每行固定 48px，仅渲染视口附近约 20 条 DOM） */}
      <div
        ref={listViewportRef}
        onScroll={handleViewportScroll}
        style={{ height: `${VIEWPORT_HEIGHT_PX}px` }}
        className="overflow-y-auto px-2 py-1.5"
      >
        {isLiveApi && liveSearchQuery.isLoading ? (
          <div className="space-y-1.5 p-1">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex h-11 items-center justify-between gap-3 rounded-xl px-3"
              >
                <div className="flex items-center gap-2.5">
                  <ShimmerBlock className="h-4 w-20" />
                  <ShimmerBlock className="h-3.5 w-14" />
                  <ShimmerBlock className="h-4 w-10 rounded" />
                </div>
                <ShimmerBlock className="h-6 w-16 rounded-full" />
              </div>
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            未找到匹配标的，请尝试其他代码或拼音缩写
          </div>
        ) : (
          <div style={{ height: `${totalHeight}px` }} className="relative w-full">
            {visibleSlice.map((candidate, offsetIdx) => {
              const idx = startIdx + offsetIdx;
              const { asset, quote, inAnyWatchlist } = candidate;
              const demoMemberIds = assetGroupIdsMap.get(asset.asset_id) ?? [];
              const inWatchlist = isLiveApi ? inAnyWatchlist : demoMemberIds.length > 0;
              const isPicking = pickingAssetId === asset.asset_id;
              const active = idx === safeIndex;

              return (
                <div
                  key={asset.asset_id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    height: `${ROW_HEIGHT_PX}px`,
                    transform: `translateY(${idx * ROW_HEIGHT_PX}px)`,
                  }}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl px-3 transition-colors",
                    active || isPicking
                      ? "bg-[var(--surface-muted)]"
                      : "hover:bg-[var(--surface-muted)]/60",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => navigateToAsset(asset.asset_id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="font-mono-code w-16 shrink-0 text-xs font-medium text-[var(--text-secondary)]">
                      {asset.symbol}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{asset.name}</span>
                        <span className="shrink-0 rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                          {getAssetTypeLabel(asset.asset_type)}
                        </span>
                        {asset.industry_name ? (
                          <span className="hidden truncate text-[11px] text-[var(--text-muted)] sm:inline">
                            {asset.industry_name}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {quote ? (
                      <div className="num-tabular flex shrink-0 items-center gap-2 text-right">
                        <span className="text-xs font-medium">
                          {formatAssetPrice(quote.close, asset.asset_type)}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-medium",
                            getDeltaBadgeClass(quote.change_pct),
                          )}
                        >
                          {formatSignedPct(quote.change_pct)}
                        </span>
                      </div>
                    ) : null}
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (isPicking) {
                          setPickingAssetId(null);
                          setDraftOverrideIds(null);
                        } else {
                          setDraftOverrideIds(isLiveApi ? null : demoMemberIds);
                          setPickingAssetId(asset.asset_id);
                        }
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                        isPicking
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                          : inWatchlist
                            ? "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                            : "border-[var(--accent)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]",
                      )}
                    >
                      {inWatchlist ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>{isLiveApi ? "已加自选" : `已选 ${demoMemberIds.length} 组`}</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" />
                          <span>自选</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToAsset(asset.asset_id)}
                      className="rounded-full p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      aria-label="进入详情"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 固定分组选择条（置于列表外部，避免撑高行高破坏虚拟滚动偏移） */}
      {pickingCandidate ? (
        <div className="border-t border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-4 py-2.5 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="truncate font-medium text-[var(--text-primary)]">
              {pickingCandidate.asset.name} ({pickingCandidate.asset.symbol}) ·{" "}
              <span className="font-normal text-[var(--text-muted)]">
                {pickingInWatchlist ? "调整所属分组" : "先选择要加入的分组"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setPickingAssetId(null);
                setDraftOverrideIds(null);
              }}
              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              取消
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {groups.map((g) => {
                const checked = draftGroupIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleDraftGroup(g.id)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                      checked
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    {checked ? <Check className="h-2.5 w-2.5" /> : null}
                    <span>{g.name}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={
                setAssetGroupsMutation.isPending ||
                (!pickingInWatchlist && draftGroupIds.length === 0)
              }
              onClick={() => {
                void handleSavePickingGroups();
              }}
              className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-[var(--accent-foreground)] transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
            >
              {setAssetGroupsMutation.isPending
                ? "保存中..."
                : pickingInWatchlist
                  ? "保存分组"
                  : "确认加入"}
            </button>
          </div>
        </div>
      ) : null}

      {/* 底部无限滚动进度状态条 */}
      <div className="num-tabular flex items-center justify-between border-t border-[var(--hairline)] bg-[var(--surface-muted)]/40 px-4 py-2 text-[11px] text-[var(--text-muted)]">
        <span>
          已加载 {results.length} / {totalCount} 只标的
        </span>
        <div className="flex items-center gap-2">
          {isFetchingNextPage ? (
            <span className="inline-flex items-center gap-1.5">
              <InlineSpinner className="h-3 w-3" label="加载更多标的" />
              <span>向下加载更多中...</span>
            </span>
          ) : hasNextPage ? (
            <button
              type="button"
              onClick={() => {
                void liveSearchQuery.fetchNextPage();
              }}
              className="hover:text-[var(--text-primary)] hover:underline"
            >
              继续下滑或点击加载更多
            </button>
          ) : results.length > 0 ? (
            <span>已展示全部标的</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * 顶栏 Ctrl+K 全局标搜索与快捷加自选弹窗（定高虚拟列表 + 向下无限滚动）。
 */
export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <GlobalSearchBody onClose={onClose} />
    </div>
  );
}
