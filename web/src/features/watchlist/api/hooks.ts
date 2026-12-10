"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  addWatchlistItemsApi,
  createAssetTradeApi,
  createWatchlistApi,
  deleteTradeRecordApi,
  fetchAssetDetailApi,
  fetchAssetIntradayApi,
  fetchAssetKlineApi,
  fetchAssetTradesApi,
  fetchHealth,
  fetchMarketOverviewApi,
  fetchMetricsCatalogApi,
  fetchSyncStatusApi,
  fetchWatchlistsApi,
  queryWatchlistApi,
  removeWatchlistItemApi,
  resetBreakerApi,
  searchAssetsApi,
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
  metricsCatalog: (assetType?: string) => ["metrics-catalog", assetType ?? "ALL"] as const,
  assetSearch: (q: string, assetTypes?: string) =>
    ["asset-search", q, assetTypes ?? "ALL"] as const,
  assetDetail: (assetId: string, window: string) => ["asset-detail", assetId, window] as const,
  assetKline: (assetId: string, params: Record<string, unknown>) =>
    ["asset-kline", assetId, params] as const,
  assetIntraday: (assetId: string, params: Record<string, unknown>) =>
    ["asset-intraday", assetId, params] as const,
  assetTrades: (assetId: string) => ["asset-trades", assetId] as const,
  syncStatus: ["sync-status"] as const,
};

/**
 * 探活后端与 PostgreSQL 双 Schema 就绪态；
 * 当后端离线或处于 degraded 时自动回退本地演示模式，保障页面零崩溃。
 */
export function useBackendAvailability() {
  const healthQuery = useQuery({
    queryKey: watchlistQueryKeys.health,
    queryFn: fetchHealth,
    retry: 0,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const isLiveApi = healthQuery.data?.status === "ok";
  return {
    isLiveApi,
    health: healthQuery.data ?? null,
    isChecking: healthQuery.isLoading,
    error: healthQuery.error,
    refetchHealth: healthQuery.refetch,
  };
}

export function useWatchlistsQuery(enabled: boolean) {
  return useQuery({
    queryKey: watchlistQueryKeys.watchlists,
    queryFn: fetchWatchlistsApi,
    enabled,
  });
}

export function useWatchlistQuery(
  request: WatchlistQueryRequest,
  options: { enabled: boolean; refetchInterval?: number | false },
) {
  return useQuery({
    queryKey: watchlistQueryKeys.watchlistQuery(request),
    queryFn: () => queryWatchlistApi(request),
    enabled: options.enabled,
    refetchInterval: options.refetchInterval ?? false,
  });
}

export function useMarketOverviewQuery(
  assetIds: string[] | undefined,
  options: { enabled: boolean; refetchInterval?: number | false },
) {
  return useQuery({
    queryKey: watchlistQueryKeys.marketOverview(assetIds),
    queryFn: () => fetchMarketOverviewApi(assetIds),
    enabled: options.enabled,
    refetchInterval: options.refetchInterval ?? false,
  });
}

export function useMetricsCatalogQuery(enabled: boolean) {
  return useQuery({
    queryKey: watchlistQueryKeys.metricsCatalog("ALL"),
    queryFn: () => fetchMetricsCatalogApi(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useAssetSearchQuery(
  q: string,
  assetType: "ALL" | "STOCK" | "ETF" | "INDEX",
  enabled: boolean,
) {
  const trimmed = q.trim();
  const assetTypes = assetType === "ALL" ? undefined : assetType;
  return useQuery({
    queryKey: watchlistQueryKeys.assetSearch(trimmed, assetTypes),
    queryFn: () => searchAssetsApi({ q: trimmed, asset_types: assetTypes, limit: 20 }),
    enabled: enabled && trimmed.length > 0,
  });
}

export function useAssetDetailQuery(
  assetId: string,
  valuationWindow: "3Y" | "5Y" | "10Y" | "ALL",
  enabled: boolean,
) {
  return useQuery({
    queryKey: watchlistQueryKeys.assetDetail(assetId, valuationWindow),
    queryFn: () =>
      fetchAssetDetailApi(assetId, {
        include_intraday: true,
        valuation_window: valuationWindow,
      }),
    enabled: enabled && Boolean(assetId),
    refetchInterval: (query) => {
      const freshness = query.state.data?.freshness;
      if (freshness?.sync_status === "SYNCING") {
        return (freshness.retry_after_sec ?? 5) * 1000;
      }
      return false;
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
) {
  return useQuery({
    queryKey: watchlistQueryKeys.assetKline(assetId, params),
    queryFn: () => fetchAssetKlineApi(assetId, params),
    enabled: enabled && Boolean(assetId),
  });
}

export function useAssetIntradayQuery(
  assetId: string,
  params: { range?: "1D" | "5D"; period?: 1 | 5 | 15 | 30 | 60 },
  enabled: boolean,
) {
  return useQuery({
    queryKey: watchlistQueryKeys.assetIntraday(assetId, params),
    queryFn: () => fetchAssetIntradayApi(assetId, params),
    enabled: enabled && Boolean(assetId),
  });
}

export function useAssetTradesQuery(assetId: string, enabled: boolean) {
  return useQuery({
    queryKey: watchlistQueryKeys.assetTrades(assetId),
    queryFn: () => fetchAssetTradesApi(assetId),
    enabled: enabled && Boolean(assetId),
  });
}

export function useSyncStatusQuery(enabled: boolean) {
  return useQuery({
    queryKey: watchlistQueryKeys.syncStatus,
    queryFn: fetchSyncStatusApi,
    enabled,
    refetchInterval: 15_000,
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
