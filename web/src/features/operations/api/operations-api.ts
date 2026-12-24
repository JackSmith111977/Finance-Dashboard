import { apiFetch, buildQueryString } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";

type ApiSchemas = components["schemas"];

export type RevenueCategoryType = "PRODUCT" | "INDUSTRY" | "REGION";
export type OperationsSyncScope = "all" | "revenue_breakdown" | "dividends";
export type PeerPeriodScope = "TTM" | "FY" | "SINGLE_Q";

export type RevenueBreakdownItem = ApiSchemas["RevenueBreakdownItem"];
export type RevenueBreakdownPeriodSeries = ApiSchemas["RevenueBreakdownPeriodSeries"];
export type RevenueBreakdownResponse = ApiSchemas["RevenueBreakdownResponse"];
export type DividendAnnualSummary = ApiSchemas["DividendAnnualSummary"];
export type DividendEventItem = ApiSchemas["DividendEventItem"];
export type DividendsResponse = ApiSchemas["DividendsResponse"];
export type OperationsSyncRequest = ApiSchemas["OperationsSyncRequest"];
export type OperationsSyncResponse = ApiSchemas["OperationsSyncResponse"];
export type PeerMetricItem = ApiSchemas["PeerMetricItem"];
export type FinancialPeersResponse = ApiSchemas["FinancialPeersResponse"];

export function fetchRevenueBreakdownApi(
  assetId: string,
  params?: {
    category_type?: RevenueCategoryType;
    report_date?: string;
  },
): Promise<RevenueBreakdownResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<RevenueBreakdownResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/operations/revenue-breakdown${qs}`,
  );
}

export function fetchDividendsApi(
  assetId: string,
  params?: { limit?: number },
): Promise<DividendsResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<DividendsResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/operations/dividends${qs}`,
  );
}

export function fetchFinancialPeersApi(
  assetId: string,
  params?: {
    peer_asset_ids?: string;
    period_scope?: PeerPeriodScope;
  },
): Promise<FinancialPeersResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<FinancialPeersResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/financials/peers${qs}`,
  );
}

export function triggerOperationsSyncApi(
  assetId: string,
  body?: OperationsSyncRequest,
): Promise<OperationsSyncResponse> {
  return apiFetch<OperationsSyncResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/operations/sync`,
    {
      method: "POST",
      body: JSON.stringify(body ?? { scope: "all" }),
    },
  );
}
