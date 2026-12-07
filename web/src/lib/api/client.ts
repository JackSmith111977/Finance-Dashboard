import type { components } from "./schema";

export type HealthResponse = components["schemas"]["HealthResponse"];

/**
 * 同源 REST API 请求封装。
 *
 * 通过 Next.js rewrites 将 `/api/v1/*` 转发至 FastAPI，避免本地跨域问题。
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

  if (!response.ok) {
    throw new Error(`API 请求失败 (${response.status}): ${path}`);
  }

  return (await response.json()) as T;
}

/**
 * 获取后端服务、PostgreSQL 与双 Schema 健康检查状态。
 */
export function fetchHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/v1/health");
}
