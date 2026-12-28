"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowDownUp, Layers, RefreshCw, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { LoadingSpinnerRing, ShimmerBlock } from "@/components/ui/loading-feedback";
import { ApiError, fetchAssetConstituentsApi } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { adaptAssetConstituents } from "../../api/adapters";
import { useAssetConstituentsQuery, watchlistQueryKeys } from "../../api/hooks";
import { formatDecimal, formatPercentile, formatSignedPct, getDeltaTextClass } from "../../format";
import type { AssetType } from "../../mock-data";

interface AssetConstituentsCardProps {
  assetId: string;
  assetType: AssetType;
  isLiveApi: boolean;
  className?: string;
}

type SortKey = "weight" | "contribution";

const INDUSTRY_COLORS = [
  "#2563eb",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#64748b",
  "#94a3b8",
];

export function AssetConstituentsCard({
  assetId,
  assetType,
  isLiveApi,
  className,
}: AssetConstituentsCardProps) {
  const queryClient = useQueryClient();
  const limit = 100;
  const query = useAssetConstituentsQuery(assetId, {
    enabled: isLiveApi && (assetType === "ETF" || assetType === "INDEX"),
    limit,
  });

  const [searchText, setSearchText] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("weight");
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const data = useMemo(
    () => (query.data ? adaptAssetConstituents(query.data) : null),
    [query.data],
  );

  const handleForceRefresh = async () => {
    if (!isLiveApi || manualRefreshing) return;
    setManualRefreshing(true);
    try {
      const fresh = await fetchAssetConstituentsApi(assetId, { limit, refresh: true });
      queryClient.setQueryData(watchlistQueryKeys.assetConstituents(assetId, limit), fresh);
    } finally {
      setManualRefreshing(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = searchText.trim().toLowerCase();
    const list = q
      ? data.items.filter(
          (item) =>
            item.symbol.toLowerCase().includes(q) ||
            item.name.toLowerCase().includes(q) ||
            (item.industry_name ?? "").toLowerCase().includes(q),
        )
      : [...data.items];

    list.sort((a, b) => {
      if (sortKey === "contribution") {
        const av = a.contribution_pct !== null ? Math.abs(Number(a.contribution_pct)) : -1;
        const bv = b.contribution_pct !== null ? Math.abs(Number(b.contribution_pct)) : -1;
        if (bv !== av) return bv - av;
      }
      const aw = a.weight !== null ? Number(a.weight) : -1;
      const bw = b.weight !== null ? Number(b.weight) : -1;
      if (bw !== aw) return bw - aw;
      return a.symbol.localeCompare(b.symbol);
    });
    return list;
  }, [data, searchText, sortKey]);

  const maxWeight = useMemo(() => {
    if (!data || data.items.length === 0) return 0;
    return data.items.reduce((max, item) => {
      const w = item.weight ? Number(item.weight) : 0;
      return w > max ? w : max;
    }, 0);
  }, [data]);

  const isEtf = assetType === "ETF";
  const title = isEtf ? "ETF 成分股穿透分析" : "指数成分股权重分析";

  if (query.isLoading) {
    return (
      <section className={cn("surface-card flex flex-col overflow-hidden p-5", className)}>
        <div className="flex shrink-0 items-center justify-between">
          <ShimmerBlock className="h-5 w-40" />
          <ShimmerBlock className="h-7 w-24 rounded-full" />
        </div>
        <div className="mt-4 flex min-h-0 flex-1 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20">
          <LoadingSpinnerRing label="正在穿透成分股与实时权重..." />
        </div>
      </section>
    );
  }

  if (!isLiveApi || query.isError || !data || data.items.length === 0) {
    const noticeMsg = !isLiveApi
      ? "当前处于离线演示模式，成分股 PCF 清单 / 中证官方权重需连接本地 FastAPI 实盘服务后自动穿透加载。"
      : query.isError
        ? query.error instanceof ApiError
          ? query.error.formatWithTrace()
          : "成分股明细拉取失败，可点击重试刷新上游通道。"
        : isEtf
          ? "暂未获取到该 ETF 的 A 股 PCF 申赎清单或季报股票重仓明细（商品、债券或部分跨境/新发基金可能不披露逐股持仓）。"
          : "暂未获取到该指数的成分股官方权重数据。";
    const actionLabel = query.isError ? "重试" : "尝试刷新";
    const onFallbackAction = query.isError
      ? () => void query.refetch()
      : () => void handleForceRefresh();

    return (
      <section className={cn("surface-card flex flex-col overflow-hidden p-5", className)}>
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {isLiveApi ? (
            <button
              type="button"
              disabled={manualRefreshing}
              onClick={onFallbackAction}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3 w-3", manualRefreshing && "animate-spin")} />
              {actionLabel}
            </button>
          ) : null}
        </div>
        <p
          className={cn(
            "mt-2.5 text-xs leading-relaxed",
            query.isError ? "text-rose-600 dark:text-rose-400" : "text-[var(--text-secondary)]",
          )}
        >
          {noticeMsg}
        </p>
      </section>
    );
  }

  const totalIndWeight = data.industry_allocation.reduce((acc, ind) => acc + Number(ind.weight), 0);

  return (
    <section className={cn("surface-card flex flex-col gap-3 overflow-hidden p-5", className)}>
      {/* 头部标题、数据口径与前十大集中度 */}
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--text-secondary)]" />
            <h2 className="text-[15px] font-semibold">{title}</h2>
            {data.source_label ? (
              <span className="inline-flex items-center rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                {data.source_label}
                {isEtf ? <GlossaryTip termKey="etf_pcf" size="xs" /> : null}
              </span>
            ) : null}
            {data.as_of_date ? (
              <span className="num-tabular text-[11px] text-[var(--text-muted)]">
                截止 {data.as_of_date}
              </span>
            ) : null}
          </div>
          <div className="num-tabular flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
            <span>
              成分股数{" "}
              <strong className="font-semibold text-[var(--text-primary)]">
                {data.total_count}
              </strong>
              {data.total_count > data.items.length ? `（展示前 ${data.items.length} 只）` : ""}
            </span>
            {data.top_10_weight ? (
              <span className="inline-flex items-center">
                前十大集中度 CR10&nbsp;
                <strong className="font-semibold text-[var(--text-primary)]">
                  {formatPercentile(data.top_10_weight, 1)}
                </strong>
                <GlossaryTip termKey="cr10" size="xs" />
              </span>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          disabled={manualRefreshing || query.isFetching}
          onClick={() => void handleForceRefresh()}
          title="强制重新拉取成分股与最新权重"
          className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <RefreshCw
            className={cn("h-3 w-3", (manualRefreshing || query.isFetching) && "animate-spin")}
          />
          <span>刷新清单</span>
        </button>
      </div>

      {/* 行业权重暴露分布条 */}
      {data.industry_allocation.length > 0 && totalIndWeight > 0 ? (
        <div className="shrink-0 space-y-1.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/35 p-3">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
            {data.industry_allocation.map((ind, idx) => {
              const pct = (Number(ind.weight) / totalIndWeight) * 100;
              return (
                <div
                  key={ind.industry_name}
                  style={{
                    width: `${Math.max(pct, 1.5)}%`,
                    backgroundColor: INDUSTRY_COLORS[idx % INDUSTRY_COLORS.length],
                  }}
                  title={`${ind.industry_name}: ${formatPercentile(ind.weight, 1)}`}
                />
              );
            })}
          </div>
          <div className="num-tabular flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            {data.industry_allocation.slice(0, 6).map((ind, idx) => (
              <span key={ind.industry_name} className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: INDUSTRY_COLORS[idx % INDUSTRY_COLORS.length] }}
                />
                <span className="text-[var(--text-secondary)]">{ind.industry_name}</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {formatPercentile(ind.weight, 1)}
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* 搜索过滤与排序切换 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="过滤代码、简称或行业..."
            className="w-full rounded-lg border border-[var(--hairline)] bg-[var(--surface)] py-1.5 pr-2.5 pl-8 text-xs outline-none focus:border-[var(--text-secondary)]"
          />
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)] p-0.5 text-[11px]">
          <ArrowDownUp className="ml-1.5 h-3 w-3 text-[var(--text-muted)]" />
          {(
            [
              { key: "weight", label: "按权重" },
              { key: "contribution", label: "按拉动贡献" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setSortKey(opt.key)}
              className={cn(
                "rounded-md px-2 py-1 font-medium transition-colors",
                sortKey === opt.key
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 成分股滚动列表 */}
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-[var(--hairline)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[var(--hairline)] bg-[var(--surface-muted)] text-[11px] text-[var(--text-muted)]">
            <tr>
              <th className="w-9 px-3 py-2 font-medium">#</th>
              <th className="px-3 py-2 font-medium">成分标的</th>
              <th className="hidden px-3 py-2 font-medium sm:table-cell">行业</th>
              <th className="px-3 py-2 font-medium">权重</th>
              <th className="px-3 py-2 text-right font-medium">现价</th>
              <th className="px-3 py-2 text-right font-medium">涨跌幅</th>
              <th className="px-3 py-2 text-right font-medium">
                <span className="inline-flex items-center justify-end">
                  拉动贡献
                  <GlossaryTip termKey="constituent_contribution" size="xs" />
                </span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--hairline)]">
            {filteredItems.map((item, idx) => {
              const wNum = item.weight ? Number(item.weight) : null;
              const barWidth =
                wNum !== null && maxWeight > 0 ? Math.min(100, (wNum / maxWeight) * 100) : 0;

              return (
                <tr
                  key={`${item.symbol}_${idx}`}
                  className="transition-colors hover:bg-[var(--surface-muted)]/40"
                >
                  <td className="num-tabular px-3 py-2 text-[11px] text-[var(--text-muted)]">
                    {idx + 1}
                  </td>
                  <td className="px-3 py-2">
                    {item.constituent_asset_id ? (
                      <Link
                        href={`/asset/${encodeURIComponent(item.constituent_asset_id)}`}
                        className="group inline-flex flex-col"
                      >
                        <span className="font-medium text-[var(--text-primary)] group-hover:underline">
                          {item.name}
                        </span>
                        <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                          {item.symbol}
                        </span>
                      </Link>
                    ) : (
                      <div className="inline-flex flex-col">
                        <span className="font-medium text-[var(--text-primary)]">{item.name}</span>
                        <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                          {item.symbol}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="hidden px-3 py-2 text-[11px] text-[var(--text-secondary)] sm:table-cell">
                    {item.industry_name ?? "--"}
                  </td>
                  <td className="num-tabular px-3 py-2">
                    <div className="flex min-w-[78px] flex-col gap-1">
                      <span className="font-medium text-[var(--text-primary)]">
                        {item.weight ? formatPercentile(item.weight, 2) : "--"}
                      </span>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                        <div
                          className="h-full rounded-full bg-blue-500/75"
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="num-tabular px-3 py-2 text-right font-medium text-[var(--text-primary)]">
                    {item.latest_price ? formatDecimal(item.latest_price, 2) : "--"}
                  </td>
                  <td
                    className={cn(
                      "num-tabular px-3 py-2 text-right font-medium",
                      getDeltaTextClass(item.change_pct),
                    )}
                  >
                    {item.change_pct ? formatSignedPct(item.change_pct, true, 2) : "--"}
                  </td>
                  <td
                    className={cn(
                      "num-tabular px-3 py-2 text-right font-semibold",
                      getDeltaTextClass(item.contribution_pct),
                    )}
                  >
                    {item.contribution_pct ? formatSignedPct(item.contribution_pct, true, 3) : "--"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
