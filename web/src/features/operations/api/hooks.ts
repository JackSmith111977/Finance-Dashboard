"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getCacheStaleTimes } from "@/lib/api/cache-policy";

import {
  type DividendsResponse,
  fetchDividendsApi,
  fetchFinancialPeersApi,
  fetchRevenueBreakdownApi,
  type FinancialPeersResponse,
  type OperationsSyncRequest,
  type PeerPeriodScope,
  type RevenueBreakdownResponse,
  type RevenueCategoryType,
  triggerOperationsSyncApi,
} from "./operations-api";

const SYNCING_POLL_MS = 3_000;

/**
 * 查询个股主营业务构成（按产品 / 行业 / 地区），同步中自动每 3 秒轮询。
 */
export function useRevenueBreakdownQuery(
  assetId: string,
  categoryType: RevenueCategoryType,
  reportDate: string | undefined,
  enabled: boolean,
) {
  const stale = getCacheStaleTimes().kline;
  return useQuery<RevenueBreakdownResponse>({
    queryKey: ["asset-operations", assetId, "revenue", categoryType, reportDate ?? "latest"],
    queryFn: () =>
      fetchRevenueBreakdownApi(assetId, {
        category_type: categoryType,
        report_date: reportDate,
      }),
    enabled: Boolean(assetId) && enabled,
    staleTime: stale,
    refetchInterval: (query) =>
      query.state.data?.freshness.sync_status === "SYNCING" ? SYNCING_POLL_MS : false,
  });
}

/**
 * 查询个股分红送配或 ETF 现金分红时间轴，同步中自动每 3 秒轮询。
 */
export function useDividendsQuery(assetId: string, enabled: boolean, limit = 40) {
  const stale = getCacheStaleTimes().kline;
  return useQuery<DividendsResponse>({
    queryKey: ["asset-operations", assetId, "dividends", limit],
    queryFn: () => fetchDividendsApi(assetId, { limit }),
    enabled: Boolean(assetId) && enabled,
    staleTime: stale,
    refetchInterval: (query) =>
      query.state.data?.freshness.sync_status === "SYNCING" ? SYNCING_POLL_MS : false,
  });
}

/**
 * 查询同业横向对比数据（支持自定义对标股，存在 SYNCING 标的时自动轮询）。
 */
export function useFinancialPeersQuery(
  assetId: string,
  periodScope: PeerPeriodScope,
  customPeerIds: string[],
  enabled: boolean,
) {
  const stale = getCacheStaleTimes().kline;
  const peerKey = customPeerIds.join(",");
  return useQuery<FinancialPeersResponse>({
    queryKey: ["asset-peers", assetId, periodScope, peerKey],
    queryFn: () =>
      fetchFinancialPeersApi(assetId, {
        period_scope: periodScope,
        peer_asset_ids: peerKey || undefined,
      }),
    enabled: Boolean(assetId) && enabled,
    staleTime: stale,
    refetchInterval: (query) =>
      query.state.data?.freshness.sync_status === "SYNCING" ? SYNCING_POLL_MS : false,
  });
}

/**
 * 手动触发主营构成与/或分红送配异步同步。
 */
export function useTriggerOperationsSyncMutation(assetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: OperationsSyncRequest) => triggerOperationsSyncApi(assetId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["asset-operations", assetId] });
      void queryClient.invalidateQueries({ queryKey: ["asset-peers", assetId] });
    },
  });
}
