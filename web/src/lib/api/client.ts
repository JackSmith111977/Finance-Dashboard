import type { components } from "./schema";

export type ApiSchemas = components["schemas"];
export type HealthResponse = ApiSchemas["HealthResponse"];
export type AssetSearchResponse = ApiSchemas["AssetSearchResponse"];
export type AssetDetailResponse = ApiSchemas["AssetDetailResponse"];
export type AssetPeersResponse = ApiSchemas["AssetPeersResponse"];
export type AssetConstituentsResponse = ApiSchemas["AssetConstituentsResponse"];
export type EtfProfileDTO = ApiSchemas["EtfProfileDTO"];
export type OrderBookLevelDTO = ApiSchemas["OrderBookLevelDTO"];
export type RealtimeSnapshotDTO = ApiSchemas["RealtimeSnapshotDTO"];
export type MarketOverviewResponse = ApiSchemas["MarketOverviewResponse"];
export type IndustryHeatmapResponse = ApiSchemas["IndustryHeatmapResponse"];
export type IndustryConstituentsHeatmapResponse = ApiSchemas["IndustryConstituentsHeatmapResponse"];
export type AssetKlineResponse = ApiSchemas["AssetKlineResponse"];
export type AssetIntradayResponse = ApiSchemas["AssetIntradayResponse"];
export type MetricCatalogResponse = ApiSchemas["MetricCatalogResponse"];
export type WatchlistGroupDTO = ApiSchemas["WatchlistGroupDTO"];
export type WatchlistListResponse = ApiSchemas["WatchlistListResponse"];
export type WatchlistCreateRequest = ApiSchemas["WatchlistCreateRequest"];
export type WatchlistUpdateRequest = ApiSchemas["WatchlistUpdateRequest"];
export type WatchlistItemsAddResponse = ApiSchemas["WatchlistItemsAddResponse"];
export type UserAssetMetaDTO = ApiSchemas["UserAssetMetaDTO"];
export type UserAssetMetaUpdateRequest = ApiSchemas["UserAssetMetaUpdateRequest"];
export type WatchlistQueryRequest = ApiSchemas["WatchlistQueryRequest"];
export type WatchlistQueryResponse = ApiSchemas["WatchlistQueryResponse"];
export type SyncTriggerRequest = ApiSchemas["SyncTriggerRequest"];
export type SyncTriggerResponse = ApiSchemas["SyncTriggerResponse"];
export type SyncStatusResponse = ApiSchemas["SyncStatusResponse"];
export type SyncRunningJobDTO = ApiSchemas["SyncRunningJobDTO"];
export type SyncFailureItemDTO = ApiSchemas["SyncFailureItemDTO"];
export type SyncCompletedItemDTO = ApiSchemas["SyncCompletedItemDTO"];
export type ScheduledJobDTO = ApiSchemas["ScheduledJobDTO"];
export type LogEntryDTO = ApiSchemas["LogEntryDTO"];
export type SyncLogsResponse = ApiSchemas["SyncLogsResponse"];
export type BreakerStateDTO = ApiSchemas["BreakerStateDTO"];
export type TradeRecordDTO = ApiSchemas["TradeRecordDTO"];
export type TradeRecordListResponse = ApiSchemas["TradeRecordListResponse"];
export type TradeRecordCreateRequest = ApiSchemas["TradeRecordCreateRequest"];
export type TradeRecordUpdateRequest = ApiSchemas["TradeRecordUpdateRequest"];
export type HealthDimensionsDTO = ApiSchemas["HealthDimensions"];
export type RiskFlagDTO = ApiSchemas["RiskFlag"];
export type BalanceSliceDTO = ApiSchemas["BalanceSlice"];
export type BalanceStructureDataDTO = ApiSchemas["BalanceStructureData"];
export type SankeyDiagramDataDTO = ApiSchemas["SankeyDiagramData"];
export type FinancialMetricPointDTO = ApiSchemas["FinancialMetricPoint"];
export type FinancialSummaryResponse = ApiSchemas["FinancialSummaryResponse"];
export type FinancialMetricsResponse = ApiSchemas["FinancialMetricsResponse"];
export type FinancialStatementsResponse = ApiSchemas["FinancialStatementsResponse"];
export type FinancialSyncRequest = ApiSchemas["FinancialSyncRequest"];
export type FinancialSyncResponse = ApiSchemas["FinancialSyncResponse"];

interface BackendErrorPayload {
  error_code?: string;
  message?: string;
  trace_id?: string;
  detail?: unknown;
}

/**
 * 标准化后端 REST 业务异常（携带机器错误码与 X-Trace-Id 链路追踪 ID）。
 */
export class ApiError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly traceId: string | null;
  readonly detail: unknown;

  constructor(
    status: number,
    errorCode: string,
    message: string,
    traceId: string | null = null,
    detail: unknown = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errorCode = errorCode;
    this.traceId = traceId;
    this.detail = detail;
  }

  formatWithTrace(): string {
    return this.traceId ? `${this.message}（追踪 ID：${this.traceId}）` : this.message;
  }
}

export function buildQueryString(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    qs.set(key, String(value));
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : "";
}

/**
 * 同源 REST API 请求封装：
 * 1. 通过 Next.js rewrites 将 `/api/v1/*` 转发至 FastAPI；
 * 2. 自动解析 `ErrorResponse` 与 `X-Trace-Id`；
 * 3. 安全处理 `204 No Content` 空响应体。
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
  });

  const headerTraceId = response.headers.get("X-Trace-Id");

  if (!response.ok) {
    let parsed: BackendErrorPayload | null = null;
    try {
      parsed = (await response.json()) as BackendErrorPayload;
    } catch {
      parsed = null;
    }
    const errorCode = parsed?.error_code ?? `HTTP_${response.status}`;
    const message = parsed?.message ?? `API 请求失败 (${response.status}): ${path}`;
    const traceId = parsed?.trace_id ?? headerTraceId;
    throw new ApiError(response.status, errorCode, message, traceId, parsed?.detail ?? null);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/v1/health");
}

export function searchAssetsApi(params: {
  q?: string;
  asset_types?: string;
  include_inactive?: boolean;
  limit?: number;
  offset?: number;
}): Promise<AssetSearchResponse> {
  return apiFetch<AssetSearchResponse>(`/api/v1/assets/search${buildQueryString(params)}`);
}

export function fetchAssetDetailApi(
  assetId: string,
  params?: {
    include_intraday?: boolean;
    valuation_window?: "3Y" | "5Y" | "10Y" | "ALL";
  },
): Promise<AssetDetailResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<AssetDetailResponse>(`/api/v1/assets/${encodeURIComponent(assetId)}${qs}`);
}

export function fetchAssetPeersApi(assetId: string, limit = 6): Promise<AssetPeersResponse> {
  const qs = buildQueryString({ limit });
  return apiFetch<AssetPeersResponse>(`/api/v1/assets/${encodeURIComponent(assetId)}/peers${qs}`);
}

export function fetchAssetConstituentsApi(
  assetId: string,
  params?: { limit?: number; refresh?: boolean },
): Promise<AssetConstituentsResponse> {
  const qs = buildQueryString({
    limit: params?.limit,
    refresh: params?.refresh ? "true" : undefined,
  });
  return apiFetch<AssetConstituentsResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/constituents${qs}`,
  );
}

export function fetchMarketOverviewApi(assetIds?: string[]): Promise<MarketOverviewResponse> {
  const qs =
    assetIds && assetIds.length > 0 ? buildQueryString({ asset_ids: assetIds.join(",") }) : "";
  return apiFetch<MarketOverviewResponse>(`/api/v1/market/overview${qs}`);
}

export function fetchIndustryHeatmapApi(): Promise<IndustryHeatmapResponse> {
  return apiFetch<IndustryHeatmapResponse>("/api/v1/market/heatmap/industries");
}

export function fetchIndustryConstituentsHeatmapApi(
  boardName: string,
): Promise<IndustryConstituentsHeatmapResponse> {
  return apiFetch<IndustryConstituentsHeatmapResponse>(
    `/api/v1/market/heatmap/industries/${encodeURIComponent(boardName)}`,
  );
}

export function fetchAssetKlineApi(
  assetId: string,
  params?: {
    period?: "1D" | "1W" | "1M";
    adjust?: "qfq" | "hfq" | "none";
    start_date?: string;
    end_date?: string;
    include_valuation?: boolean;
    include_intraday?: boolean;
  },
): Promise<AssetKlineResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<AssetKlineResponse>(
    `/api/v1/market/assets/${encodeURIComponent(assetId)}/kline${qs}`,
  );
}

export function fetchAssetIntradayApi(
  assetId: string,
  params?: {
    range?: "1D" | "5D";
    period?: 1 | 5 | 15 | 30 | 60;
  },
): Promise<AssetIntradayResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<AssetIntradayResponse>(
    `/api/v1/market/assets/${encodeURIComponent(assetId)}/intraday${qs}`,
  );
}

export function fetchBoardKlineApi(
  boardName: string,
  params?: {
    period?: "1D" | "1W" | "1M";
  },
): Promise<AssetKlineResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<AssetKlineResponse>(
    `/api/v1/market/boards/${encodeURIComponent(boardName)}/kline${qs}`,
  );
}

export function fetchBoardIntradayApi(
  boardName: string,
  params?: {
    range?: "1D" | "5D";
  },
): Promise<AssetIntradayResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<AssetIntradayResponse>(
    `/api/v1/market/boards/${encodeURIComponent(boardName)}/intraday${qs}`,
  );
}

export function fetchMetricsCatalogApi(
  assetType?: "STOCK" | "ETF" | "INDEX",
): Promise<MetricCatalogResponse> {
  const qs = buildQueryString({ asset_type: assetType });
  return apiFetch<MetricCatalogResponse>(`/api/v1/metrics/catalog${qs}`);
}

export function fetchWatchlistsApi(): Promise<WatchlistListResponse> {
  return apiFetch<WatchlistListResponse>("/api/v1/watchlists");
}

export function createWatchlistApi(body: WatchlistCreateRequest): Promise<WatchlistGroupDTO> {
  return apiFetch<WatchlistGroupDTO>("/api/v1/watchlists", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateWatchlistApi(
  watchlistId: number,
  body: WatchlistUpdateRequest,
): Promise<WatchlistGroupDTO> {
  return apiFetch<WatchlistGroupDTO>(`/api/v1/watchlists/${watchlistId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteWatchlistApi(watchlistId: number): Promise<void> {
  return apiFetch<void>(`/api/v1/watchlists/${watchlistId}`, {
    method: "DELETE",
  });
}

export function reorderWatchlistsApi(orderedIds: number[]): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>("/api/v1/watchlists/reorder", {
    method: "PUT",
    body: JSON.stringify({ ordered_ids: orderedIds }),
  });
}

export function addWatchlistItemsApi(
  watchlistId: number,
  assetIds: string[],
): Promise<WatchlistItemsAddResponse> {
  return apiFetch<WatchlistItemsAddResponse>(`/api/v1/watchlists/${watchlistId}/items`, {
    method: "POST",
    body: JSON.stringify({ asset_ids: assetIds }),
  });
}

export function removeWatchlistItemApi(watchlistId: number, assetId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/watchlists/${watchlistId}/items/${encodeURIComponent(assetId)}`, {
    method: "DELETE",
  });
}

export function reorderWatchlistItemsApi(
  watchlistId: number,
  orderedAssetIds: string[],
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/v1/watchlists/${watchlistId}/items/reorder`, {
    method: "PUT",
    body: JSON.stringify({ ordered_asset_ids: orderedAssetIds }),
  });
}

export function updateAssetMetaApi(
  assetId: string,
  body: UserAssetMetaUpdateRequest,
): Promise<UserAssetMetaDTO> {
  return apiFetch<UserAssetMetaDTO>(`/api/v1/assets/${encodeURIComponent(assetId)}/meta`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function queryWatchlistApi(body: WatchlistQueryRequest): Promise<WatchlistQueryResponse> {
  return apiFetch<WatchlistQueryResponse>("/api/v1/watchlist/query", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function triggerSyncApi(body: SyncTriggerRequest): Promise<SyncTriggerResponse> {
  return apiFetch<SyncTriggerResponse>("/api/v1/sync/trigger", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface SyncLogsQueryParams {
  stream?: "app" | "error";
  level?: "ALL" | "INFO" | "WARNING" | "ERROR";
  category?: "ALL" | "sync" | "provider" | "breaker" | "http" | "scheduler";
  exclude_routine_http?: boolean;
  q?: string;
  limit?: number;
}

export function fetchSyncStatusApi(): Promise<SyncStatusResponse> {
  return apiFetch<SyncStatusResponse>("/api/v1/sync/status");
}

export function fetchSyncLogsApi(params?: SyncLogsQueryParams): Promise<SyncLogsResponse> {
  const qs = buildQueryString({
    stream: params?.stream,
    level: params?.level,
    category: params?.category,
    exclude_routine_http: params?.exclude_routine_http,
    q: params?.q,
    limit: params?.limit,
  });
  return apiFetch<SyncLogsResponse>(`/api/v1/sync/logs${qs}`);
}

export function resetBreakerApi(domain: string): Promise<BreakerStateDTO> {
  return apiFetch<BreakerStateDTO>(`/api/v1/sync/breakers/${encodeURIComponent(domain)}/reset`, {
    method: "POST",
  });
}

export function fetchAssetTradesApi(
  assetId: string,
  params?: {
    start_date?: string;
    end_date?: string;
    side?: "BUY" | "SELL";
  },
): Promise<TradeRecordListResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<TradeRecordListResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/trades${qs}`,
  );
}

export function createAssetTradeApi(
  assetId: string,
  body: TradeRecordCreateRequest,
): Promise<TradeRecordDTO> {
  return apiFetch<TradeRecordDTO>(`/api/v1/assets/${encodeURIComponent(assetId)}/trades`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateTradeRecordApi(
  tradeId: number,
  body: TradeRecordUpdateRequest,
): Promise<TradeRecordDTO> {
  return apiFetch<TradeRecordDTO>(`/api/v1/trades/${tradeId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteTradeRecordApi(tradeId: number): Promise<void> {
  return apiFetch<void>(`/api/v1/trades/${tradeId}`, {
    method: "DELETE",
  });
}

export function fetchFinancialSummaryApi(
  assetId: string,
  periodScope: "TTM" | "FY" | "SINGLE_Q" = "TTM",
): Promise<FinancialSummaryResponse> {
  const qs = buildQueryString({ period_scope: periodScope });
  return apiFetch<FinancialSummaryResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/financials/summary${qs}`,
  );
}

export function fetchFinancialMetricsApi(
  assetId: string,
  params?: {
    period_scope?: "FY" | "SINGLE_Q" | "TTM" | "CUMULATIVE";
    limit?: number;
  },
): Promise<FinancialMetricsResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<FinancialMetricsResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/financials/metrics${qs}`,
  );
}

export function fetchFinancialStatementsApi(
  assetId: string,
  params?: {
    statement_type?: "BALANCE_SHEET" | "INCOME_STATEMENT" | "CASH_FLOW";
    view?: "CUMULATIVE" | "SINGLE_Q";
    limit?: number;
  },
): Promise<FinancialStatementsResponse> {
  const qs = buildQueryString(params ?? {});
  return apiFetch<FinancialStatementsResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/financials/statements${qs}`,
  );
}

export function triggerFinancialSyncApi(
  assetId: string,
  body?: FinancialSyncRequest,
): Promise<FinancialSyncResponse> {
  return apiFetch<FinancialSyncResponse>(
    `/api/v1/assets/${encodeURIComponent(assetId)}/financials/sync`,
    {
      method: "POST",
      body: JSON.stringify(body ?? { mode: "incremental" }),
    },
  );
}
