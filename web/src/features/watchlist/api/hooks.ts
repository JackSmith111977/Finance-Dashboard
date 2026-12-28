"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { getCacheStaleTimes, isCnMarketTradingSession } from "@/lib/api/cache-policy";
import {
  addWatchlistItemsApi,
  createAssetTradeApi,
  createWatchlistApi,
  deleteTradeRecordApi,
  fetchAssetConstituentsApi,
  fetchAssetDetailApi,
  fetchAssetIntradayApi,
  fetchAssetKlineApi,
  fetchAssetPeersApi,
  fetchAssetTradesApi,
  fetchBoardIntradayApi,
  fetchBoardKlineApi,
  fetchHealth,
  fetchIndustryConstituentsHeatmapApi,
  fetchIndustryHeatmapApi,
  fetchMarketOverviewApi,
  fetchMetricsCatalogApi,
  fetchSyncLogsApi,
  fetchSyncStatusApi,
  fetchWatchlistsApi,
  queryWatchlistApi,
  removeWatchlistItemApi,
  resetBreakerApi,
  searchAssetsApi,
  type SyncLogsQueryParams,
  type SyncTriggerRequest,
  type TradeRecordCreateRequest,
  type TradeRecordUpdateRequest,
  triggerSyncApi,
  updateAssetMetaApi,
  updateTradeRecordApi,
  type UserAssetMetaUpdateRequest,
  type WatchlistQueryRequest,
} from "@/lib/api/client";

export const watchlistQueryKeys = {
  health: ["health"] as const,
  watchlists: ["watchlists"] as const,
  watchlistQuery: (req: WatchlistQueryRequest) => ["watchlist-query", req] as const,
  marketOverview: (assetIds?: string[]) => ["market-overview", assetIds ?? []] as const,
  industryHeatmap: ["market-industry-heatmap"] as const,
  industryConstituents: (boardName: string) => ["market-industry-constituents", boardName] as const,
  metricsCatalog: (assetType?: string) => ["metrics-catalog", assetType ?? "ALL"] as const,
  assetSearch: (q: string, assetTypes?: string) =>
    ["asset-search", q, assetTypes ?? "ALL"] as const,
  assetDetail: (assetId: string, window: string) => ["asset-detail", assetId, window] as const,
  assetPeers: (assetId: string, limit: number) => ["asset-peers", assetId, limit] as const,
  assetConstituents: (assetId: string, limit: number) =>
    ["asset-constituents", assetId, limit] as const,
  assetKline: (assetId: string, params: Record<string, unknown>) =>
    ["asset-kline", assetId, params] as const,
  assetIntraday: (assetId: string, params: Record<string, unknown>) =>
    ["asset-intraday", assetId, params] as const,
  boardKline: (boardName: string, period: string) => ["board-kline", boardName, period] as const,
  boardIntraday: (boardName: string, range: string) =>
    ["board-intraday", boardName, range] as const,
  assetTrades: (assetId: string) => ["asset-trades", assetId] as const,
  syncStatus: ["sync-status"] as const,
  syncLogs: (params: SyncLogsQueryParams) => ["sync-logs", params] as const,
};

/**
 * 探活后端与 PostgreSQL 双 Schema 就绪态；
 * 当后端离线或处于 degraded 时自动回退本地演示模式，保障页面零崩溃。
 */
export function useBackendAvailability() {
  const cachePolicy = getCacheStaleTimes();
  const healthQuery = useQuery({
    queryKey: watchlistQueryKeys.health,
    queryFn: fetchHealth,
    retry: 0,
    staleTime: cachePolicy.health,
    gcTime: cachePolicy.gcTime,
    refetchOnWindowFocus: false,
  });

  // 乐观假定在线，避免页面首屏所有业务查询被 /health 串行卡住；探活明确失败或降级再回退 Demo 模式
  const isOffline =
    healthQuery.isError || (healthQuery.isSuccess && healthQuery.data?.status !== "ok");
  const isLiveApi = !isOffline;
  return {
    isLiveApi,
    health: healthQuery.data ?? null,
    isChecking: healthQuery.isLoading,
    error: healthQuery.error,
    refetchHealth: healthQuery.refetch,
  };
}

export function useWatchlistsQuery(enabled: boolean) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.watchlists,
    queryFn: fetchWatchlistsApi,
    enabled,
    staleTime: cachePolicy.staticMeta,
    gcTime: cachePolicy.gcTime,
  });
}

export function useWatchlistQuery(
  request: WatchlistQueryRequest,
  options: { enabled: boolean; refetchInterval?: number | false },
) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.watchlistQuery(request),
    queryFn: () => queryWatchlistApi(request),
    enabled: options.enabled,
    staleTime: cachePolicy.watchlist,
    gcTime: cachePolicy.gcTime,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const freshness = query.state.data?.freshness;
      if (freshness?.sync_status === "SYNCING") {
        return Math.max(1500, (freshness.retry_after_sec ?? 2) * 1000);
      }
      return options.refetchInterval ?? false;
    },
  });
}

export function useMarketOverviewQuery(
  assetIds: string[] | undefined,
  options: { enabled: boolean; refetchInterval?: number | false },
) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.marketOverview(assetIds),
    queryFn: () => fetchMarketOverviewApi(assetIds),
    enabled: options.enabled,
    staleTime: cachePolicy.overview,
    gcTime: cachePolicy.gcTime,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const data = query.state.data;
      const freshness = data?.freshness;
      if (freshness?.sync_status === "SYNCING") {
        return Math.max(1500, (freshness.retry_after_sec ?? 2) * 1000);
      }
      const breadth = data?.breadth;
      const emptyBreadth =
        breadth !== undefined &&
        (breadth.up_count ?? 0) + (breadth.flat_count ?? 0) + (breadth.down_count ?? 0) === 0;
      if (freshness?.is_stale && emptyBreadth) {
        return 15_000;
      }
      return options.refetchInterval ?? false;
    },
  });
}

export function useIndustryHeatmapQuery(enabled: boolean) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.industryHeatmap,
    queryFn: fetchIndustryHeatmapApi,
    enabled,
    staleTime: cachePolicy.intraday,
    gcTime: cachePolicy.gcTime,
    refetchOnWindowFocus: false,
  });
}

export function useIndustryConstituentsHeatmapQuery(boardName: string | null, enabled: boolean) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.industryConstituents(boardName ?? ""),
    queryFn: () => fetchIndustryConstituentsHeatmapApi(boardName ?? ""),
    enabled: enabled && Boolean(boardName),
    staleTime: cachePolicy.intraday,
    gcTime: cachePolicy.gcTime,
    refetchOnWindowFocus: false,
  });
}

export function useMetricsCatalogQuery(enabled: boolean) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.metricsCatalog("ALL"),
    queryFn: () => fetchMetricsCatalogApi(),
    enabled,
    staleTime: cachePolicy.staticMeta,
    gcTime: cachePolicy.gcTime,
  });
}

export function useAssetSearchQuery(
  q: string,
  assetType: "ALL" | "STOCK" | "ETF" | "INDEX",
  enabled: boolean,
) {
  const cachePolicy = getCacheStaleTimes();
  const trimmed = q.trim();
  const assetTypes = assetType === "ALL" ? undefined : assetType;
  return useQuery({
    queryKey: watchlistQueryKeys.assetSearch(trimmed, assetTypes),
    queryFn: () => searchAssetsApi({ q: trimmed || undefined, asset_types: assetTypes, limit: 20 }),
    enabled,
    staleTime: cachePolicy.staticMeta,
    gcTime: cachePolicy.gcTime,
    placeholderData: keepPreviousData,
  });
}

export function useInfiniteAssetSearchQuery(
  q: string,
  assetType: "ALL" | "STOCK" | "ETF" | "INDEX",
  enabled: boolean,
  pageSize = 60,
) {
  const cachePolicy = getCacheStaleTimes();
  const trimmed = q.trim();
  const assetTypes = assetType === "ALL" ? undefined : assetType;
  return useInfiniteQuery({
    queryKey: ["asset-search-infinite", trimmed, assetTypes ?? "ALL", pageSize] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      searchAssetsApi({
        q: trimmed || undefined,
        asset_types: assetTypes,
        limit: pageSize,
        offset: pageParam,
      }),
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage.has_more) return undefined;
      return allPages.reduce((acc, page) => acc + (page.items?.length ?? 0), 0);
    },
    enabled,
    staleTime: cachePolicy.staticMeta,
    gcTime: cachePolicy.gcTime,
  });
}

function resolveTradingPollInterval(interval: number | false | undefined): number | false {
  if (!interval) return false;
  return isCnMarketTradingSession() ? interval : false;
}

export function useAssetDetailQuery(
  assetId: string,
  valuationWindow: "3Y" | "5Y" | "10Y" | "ALL",
  enabled: boolean,
  options?: { refetchInterval?: number | false },
) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.assetDetail(assetId, valuationWindow),
    queryFn: () =>
      fetchAssetDetailApi(assetId, {
        include_intraday: true,
        valuation_window: valuationWindow,
      }),
    enabled: enabled && Boolean(assetId),
    staleTime: cachePolicy.assetDetail,
    gcTime: cachePolicy.gcTime,
    // 维持默认不设 keepPreviousData，避免切标的时闪现旧标的数据；TanStack Query 默认 refetchIntervalInBackground: false，切后台自动暂停
    refetchInterval: (query) => {
      const freshness = query.state.data?.freshness;
      if (freshness?.sync_status === "SYNCING") {
        return Math.max(1500, (freshness.retry_after_sec ?? 2) * 1000);
      }
      return resolveTradingPollInterval(options?.refetchInterval);
    },
  });
}

export function useAssetKlineQuery(
  assetId: string,
  params: {
    period?: "1D" | "1W" | "1M";
    adjust?: "qfq" | "hfq" | "none";
    start_date?: string;
    end_date?: string;
    include_valuation?: boolean;
    include_intraday?: boolean;
  },
  enabled: boolean,
  options?: { refetchInterval?: number | false },
) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.assetKline(assetId, params),
    queryFn: () => fetchAssetKlineApi(assetId, params),
    enabled: enabled && Boolean(assetId),
    staleTime: cachePolicy.kline,
    gcTime: cachePolicy.gcTime,
    refetchInterval: (query) => {
      const freshness = query.state.data?.freshness;
      if (freshness?.sync_status === "SYNCING") {
        return Math.max(1500, (freshness.retry_after_sec ?? 2) * 1000);
      }
      return resolveTradingPollInterval(options?.refetchInterval);
    },
  });
}

export function useAssetIntradayQuery(
  assetId: string,
  params: { range?: "1D" | "5D"; period?: 1 | 5 | 15 | 30 | 60 },
  enabled: boolean,
  options?: { refetchInterval?: number | false },
) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.assetIntraday(assetId, params),
    queryFn: () => fetchAssetIntradayApi(assetId, params),
    enabled: enabled && Boolean(assetId),
    staleTime: cachePolicy.intraday,
    gcTime: cachePolicy.gcTime,
    refetchInterval: () => resolveTradingPollInterval(options?.refetchInterval),
  });
}

export function useAssetPeersQuery(assetId: string, enabled: boolean, limit = 6) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.assetPeers(assetId, limit),
    queryFn: () => fetchAssetPeersApi(assetId, limit),
    enabled: enabled && Boolean(assetId),
    staleTime: cachePolicy.staticMeta,
    gcTime: cachePolicy.gcTime,
  });
}

export function useAssetConstituentsQuery(
  assetId: string,
  options: { enabled: boolean; limit?: number },
) {
  const limit = options.limit ?? 100;
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.assetConstituents(assetId, limit),
    queryFn: () => fetchAssetConstituentsApi(assetId, { limit }),
    enabled: options.enabled && Boolean(assetId),
    staleTime: cachePolicy.assetDetail,
    gcTime: cachePolicy.gcTime,
    refetchOnWindowFocus: false,
  });
}

export function useBoardKlineQuery(
  boardName: string,
  period: "1D" | "1W" | "1M",
  enabled: boolean,
  options?: { refetchInterval?: number | false },
) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.boardKline(boardName, period),
    queryFn: () => fetchBoardKlineApi(boardName, { period }),
    enabled: enabled && Boolean(boardName),
    staleTime: cachePolicy.kline,
    gcTime: cachePolicy.gcTime,
    refetchInterval: () => resolveTradingPollInterval(options?.refetchInterval),
  });
}

export function useBoardIntradayQuery(
  boardName: string,
  range: "1D" | "5D",
  enabled: boolean,
  options?: { refetchInterval?: number | false },
) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.boardIntraday(boardName, range),
    queryFn: () => fetchBoardIntradayApi(boardName, { range }),
    enabled: enabled && Boolean(boardName),
    staleTime: cachePolicy.intraday,
    gcTime: cachePolicy.gcTime,
    refetchInterval: () => resolveTradingPollInterval(options?.refetchInterval),
  });
}

export function useAssetTradesQuery(assetId: string, enabled: boolean) {
  const cachePolicy = getCacheStaleTimes();
  return useQuery({
    queryKey: watchlistQueryKeys.assetTrades(assetId),
    queryFn: () => fetchAssetTradesApi(assetId),
    enabled: enabled && Boolean(assetId),
    staleTime: cachePolicy.staticMeta,
    gcTime: cachePolicy.gcTime,
  });
}

export function useSyncStatusQuery(enabled: boolean) {
  return useQuery({
    queryKey: watchlistQueryKeys.syncStatus,
    queryFn: fetchSyncStatusApi,
    enabled,
    staleTime: 2_000,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => ((query.state.data?.running_jobs?.length ?? 0) > 0 ? 2500 : 15_000),
  });
}

export function useSyncLogsQuery(
  params: SyncLogsQueryParams,
  options: { enabled: boolean; autoRefresh: boolean },
) {
  return useQuery({
    queryKey: watchlistQueryKeys.syncLogs(params),
    queryFn: () => fetchSyncLogsApi(params),
    enabled: options.enabled,
    staleTime: 2_000,
    placeholderData: keepPreviousData,
    refetchInterval: options.autoRefresh ? 5000 : false,
  });
}

export function useCreateWatchlistMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { name: string; description?: string }) => createWatchlistApi(vars),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.watchlists });
    },
  });
}

export function useSetAssetGroupsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      assetId: string;
      currentGroupIds: number[];
      targetGroupIds: number[];
    }) => {
      const currentSet = new Set(vars.currentGroupIds);
      const targetSet = new Set(vars.targetGroupIds);
      const toAdd = vars.targetGroupIds.filter((id) => !currentSet.has(id));
      const toRemove = vars.currentGroupIds.filter((id) => !targetSet.has(id));

      await Promise.all([
        ...toAdd.map((gid) => addWatchlistItemsApi(gid, [vars.assetId])),
        ...toRemove.map((gid) => removeWatchlistItemApi(gid, vars.assetId)),
      ]);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.watchlists });
      void qc.invalidateQueries({ queryKey: ["watchlist-query"] });
      void qc.invalidateQueries({ queryKey: ["asset-search"] });
      void qc.invalidateQueries({ queryKey: ["asset-detail", vars.assetId] });
    },
  });
}

export function useRemoveWatchlistItemMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { watchlistId: number; assetId: string }) =>
      removeWatchlistItemApi(vars.watchlistId, vars.assetId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.watchlists });
      void qc.invalidateQueries({ queryKey: ["watchlist-query"] });
    },
  });
}

export function useUpdateAssetMetaMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { assetId: string; body: UserAssetMetaUpdateRequest }) =>
      updateAssetMetaApi(vars.assetId, vars.body),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["watchlist-query"] });
      void qc.invalidateQueries({ queryKey: ["asset-detail", vars.assetId] });
    },
  });
}

export function useCreateTradeMutation(assetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TradeRecordCreateRequest) => createAssetTradeApi(assetId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.assetTrades(assetId) });
    },
  });
}

export function useUpdateTradeMutation(assetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { tradeId: number; body: TradeRecordUpdateRequest }) =>
      updateTradeRecordApi(vars.tradeId, vars.body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.assetTrades(assetId) });
    },
  });
}

export function useDeleteTradeMutation(assetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tradeId: number) => deleteTradeRecordApi(tradeId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.assetTrades(assetId) });
    },
  });
}

export function useTriggerSyncMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SyncTriggerRequest) => triggerSyncApi(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.syncStatus });
      void qc.invalidateQueries({ queryKey: ["sync-logs"] });
      void qc.invalidateQueries({ queryKey: ["watchlist-query"] });
      void qc.invalidateQueries({ queryKey: ["market-overview"] });
    },
  });
}

export function useResetBreakerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (domain: string) => resetBreakerApi(domain),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: watchlistQueryKeys.syncStatus });
    },
  });
}
