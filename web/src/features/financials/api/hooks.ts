"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getCacheStaleTimes } from "@/lib/api/cache-policy";
import {
  fetchFinancialMetricsApi,
  fetchFinancialStatementsApi,
  fetchFinancialSummaryApi,
  type FinancialMetricsResponse,
  type FinancialStatementsResponse,
  type FinancialSummaryResponse,
  type FinancialSyncRequest,
  triggerFinancialSyncApi,
} from "@/lib/api/client";

const SYNCING_POLL_MS = 3_000;

/**
 * 查询个股 30 秒体检摘要（同步中自动每 3 秒轮询直到就绪）。
 */
export function useFinancialSummaryQuery(
  assetId: string,
  periodScope: "TTM" | "FY" | "SINGLE_Q",
  enabled: boolean,
) {
  const stale = getCacheStaleTimes().kline;
  return useQuery<FinancialSummaryResponse>({
    queryKey: ["asset-financials", assetId, "summary", periodScope],
    queryFn: () => fetchFinancialSummaryApi(assetId, periodScope),
    enabled: Boolean(assetId) && enabled,
    staleTime: stale,
    refetchInterval: (query) =>
      query.state.data?.freshness.sync_status === "SYNCING" ? SYNCING_POLL_MS : false,
  });
}

/**
 * 查询个股多期衍生指标时序（附带五维雷达、双环构成与桑基图以支撑零请求年份联动）。
 */
export function useFinancialMetricsQuery(
  assetId: string,
  periodScope: "FY" | "SINGLE_Q" | "TTM" | "CUMULATIVE",
  limit: number,
  enabled: boolean,
) {
  const stale = getCacheStaleTimes().kline;
  return useQuery<FinancialMetricsResponse>({
    queryKey: ["asset-financials", assetId, "metrics", periodScope, limit],
    queryFn: () => fetchFinancialMetricsApi(assetId, { period_scope: periodScope, limit }),
    enabled: Boolean(assetId) && enabled,
    staleTime: stale,
    refetchInterval: (query) =>
      query.state.data?.freshness.sync_status === "SYNCING" ? SYNCING_POLL_MS : false,
  });
}

/**
 * 查询原始三大报表标准化矩阵。
 */
export function useFinancialStatementsQuery(
  assetId: string,
  statementType: "BALANCE_SHEET" | "INCOME_STATEMENT" | "CASH_FLOW",
  view: "CUMULATIVE" | "SINGLE_Q",
  limit: number,
  enabled: boolean,
) {
  const stale = getCacheStaleTimes().kline;
  return useQuery<FinancialStatementsResponse>({
    queryKey: ["asset-financials", assetId, "statements", statementType, view, limit],
    queryFn: () =>
      fetchFinancialStatementsApi(assetId, {
        statement_type: statementType,
        view,
        limit,
      }),
    enabled: Boolean(assetId) && enabled,
    staleTime: stale,
    refetchInterval: (query) =>
      query.state.data?.freshness.sync_status === "SYNCING" ? SYNCING_POLL_MS : false,
  });
}

/**
 * 触发财报增量同步、拉取全历史或仅本地重算。
 */
export function useTriggerFinancialSyncMutation(assetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: FinancialSyncRequest) => triggerFinancialSyncApi(assetId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["asset-financials", assetId] });
    },
  });
}
