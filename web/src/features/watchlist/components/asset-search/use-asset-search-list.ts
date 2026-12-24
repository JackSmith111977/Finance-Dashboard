"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { adaptAssetSummary } from "../../api/adapters";
import { useBackendAvailability, useInfiniteAssetSearchQuery } from "../../api/hooks";
import {
  DEMO_ASSET_SEEDS,
  type AssetSummary,
  type AssetType,
  type DailyQuoteSnapshot,
} from "../../mock-data";
import { useWatchlistDemoStore } from "../../use-watchlist-demo-store";

export type SearchTypeFilter = "ALL" | AssetType;

export interface SearchCandidate {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot | null;
  inAnyWatchlist: boolean;
  inDefaultWatchlist: boolean;
}

export const SEARCH_ROW_HEIGHT_PX = 48;
export const SEARCH_VIEWPORT_HEIGHT_PX = 336;
const OVERSCAN_ROWS = 6;
const LOAD_MORE_THRESHOLD_PX = 240;
const PAGE_SIZE = 60;

interface UseAssetSearchListOptions {
  initialTypeFilter?: SearchTypeFilter;
  excludeAssetIds?: string[];
}

/**
 * 全站通用标的搜索列表 Hook：封装防抖、全市场无限分页、离线 Demo 过滤与定高虚拟滚动。
 */
export function useAssetSearchList({
  initialTypeFilter = "ALL",
  excludeAssetIds,
}: UseAssetSearchListOptions = {}) {
  const demoGroups = useWatchlistDemoStore((s) => s.groups);
  const { isLiveApi } = useBackendAvailability();

  const listViewportRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter>(initialTypeFilter);
  const [scrollTop, setScrollTop] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const excludeSet = useMemo(() => new Set(excludeAssetIds ?? []), [excludeAssetIds]);

  const liveSearchQuery = useInfiniteAssetSearchQuery(
    debouncedQuery,
    typeFilter,
    isLiveApi,
    PAGE_SIZE,
  );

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
          if (seen.has(item.asset_id) || excludeSet.has(item.asset_id)) continue;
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
      if (excludeSet.has(seed.asset.asset_id)) return false;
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
  }, [assetGroupIdsMap, excludeSet, isLiveApi, livePages, query, typeFilter]);

  const totalCount = isLiveApi
    ? (livePages?.[livePages.length - 1]?.total ?? results.length)
    : results.length;
  const hasNextPage = isLiveApi && Boolean(liveSearchQuery.hasNextPage);
  const isFetchingNextPage = isLiveApi && liveSearchQuery.isFetchingNextPage;

  const safeIndex = Math.min(activeIndex, Math.max(0, results.length - 1));
  const totalHeight = results.length * SEARCH_ROW_HEIGHT_PX;
  const startIdx = Math.max(0, Math.floor(scrollTop / SEARCH_ROW_HEIGHT_PX) - OVERSCAN_ROWS);
  const endIdx = Math.min(
    results.length,
    Math.ceil((scrollTop + SEARCH_VIEWPORT_HEIGHT_PX) / SEARCH_ROW_HEIGHT_PX) + OVERSCAN_ROWS,
  );
  const visibleSlice = results.slice(startIdx, endIdx);

  const resetScrollPosition = () => {
    setActiveIndex(0);
    setScrollTop(0);
    if (listViewportRef.current) {
      listViewportRef.current.scrollTop = 0;
    }
  };

  const ensureIndexInView = (nextIdx: number) => {
    const el = listViewportRef.current;
    if (!el) return;
    const itemTop = nextIdx * SEARCH_ROW_HEIGHT_PX;
    const itemBottom = itemTop + SEARCH_ROW_HEIGHT_PX;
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

  const moveActiveIndex = (delta: number) => {
    const nextIdx = Math.max(0, Math.min(results.length - 1, safeIndex + delta));
    setActiveIndex(nextIdx);
    ensureIndexInView(nextIdx);
    if (delta > 0 && hasNextPage && !isFetchingNextPage && nextIdx >= results.length - 6) {
      void liveSearchQuery.fetchNextPage();
    }
  };

  return {
    isLiveApi,
    listViewportRef,
    query,
    setQuery,
    typeFilter,
    setTypeFilter,
    results,
    visibleSlice,
    totalCount,
    totalHeight,
    startIdx,
    safeIndex,
    setActiveIndex,
    assetGroupIdsMap,
    hasNextPage,
    isFetchingNextPage,
    isLoadingLive: isLiveApi && liveSearchQuery.isLoading,
    isSearchingLive: isLiveApi && liveSearchQuery.isFetching,
    fetchNextPage: () => void liveSearchQuery.fetchNextPage(),
    resetScrollPosition,
    handleViewportScroll,
    moveActiveIndex,
  };
}
