"use client";

import { Check, Flame, Pencil, Plus, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { InlineSpinner, ShimmerBlock, TopLoadingBar } from "@/components/ui/loading-feedback";
import { cn } from "@/lib/utils";

import { adaptMarketOverview } from "../../api/adapters";
import { useBackendAvailability, useMarketOverviewQuery } from "../../api/hooks";
import {
  formatCompactAmount,
  formatDecimal,
  formatSignedPct,
  getDeltaBadgeClass,
  getDeltaTextClass,
} from "../../format";
import { getDemoMarketOverview } from "../../mock-data";
import { useWatchlistDemoStore } from "../../use-watchlist-demo-store";
import { MiniSparkline } from "../mini-sparkline";
import { MarketIndustryHeatmap } from "./market-industry-heatmap";

type OverviewIndexItem = ReturnType<typeof getDemoMarketOverview>["indices"][number];

/**
 * 单个大盘指标槽位的核心展示内容（浏览态与编辑态复用）。
 */
function OverviewSlotContent({
  item,
  reserveCloseSpace = false,
  isSparklineSyncing = false,
}: {
  item: OverviewIndexItem;
  reserveCloseSpace?: boolean;
  isSparklineSyncing?: boolean;
}) {
  const pctNum = Number(item.quote.change_pct);
  return (
    <>
      <div
        className={cn("flex items-baseline justify-between gap-1.5", reserveCloseSpace && "pr-5")}
      >
        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
          {item.asset.name}
        </span>
        <span className="font-mono-code hidden text-[10px] text-[var(--text-muted)] xl:inline">
          {item.asset.symbol}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-1.5">
        <span
          className={cn("num-tabular truncate text-base font-semibold", getDeltaTextClass(pctNum))}
        >
          {formatDecimal(item.quote.close, 2)}
        </span>
        <span
          className={cn(
            "num-tabular shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium",
            getDeltaBadgeClass(pctNum),
          )}
        >
          {formatSignedPct(pctNum)}
        </span>
      </div>

      {item.sparkline.length >= 2 ? (
        <MiniSparkline
          values={item.sparkline}
          prevClose={Number(item.quote.prev_close)}
          isPositive={pctNum >= 0}
          className="h-6 w-full overflow-visible"
        />
      ) : isSparklineSyncing ? (
        <div className="flex h-6 w-full items-center justify-center">
          <InlineSpinner className="h-3.5 w-3.5" label={`加载 ${item.asset.name} 分时`} />
        </div>
      ) : (
        <svg viewBox="0 0 132 24" className="h-6 w-full" aria-hidden="true">
          <line
            x1="0"
            y1="12"
            x2="132"
            y2="12"
            stroke="var(--tick)"
            strokeWidth="1.2"
            strokeDasharray="3 4"
          />
        </svg>
      )}
    </>
  );
}

/**
 * 大盘信息区（第一行两市涨平跌与成交额 + 第二行固定 5 槽位指数，支持卡片内直接关闭移除与加号添加指标）。
 */
export function MarketOverviewStrip() {
  const { overviewSlots, intradayPollingEnabled, clearOverviewSlot, setOverviewSlot } =
    useWatchlistDemoStore();
  const { isLiveApi } = useBackendAvailability();

  const [overviewTab, setOverviewTab] = useState<"indices" | "heatmap">("indices");
  const [isEditing, setIsEditing] = useState(false);
  const [addingSlotIndex, setAddingSlotIndex] = useState<number | null>(null);
  const demoOverview = useMemo(() => getDemoMarketOverview(), []);

  const validSlotIds = useMemo(
    () => overviewSlots.filter((id): id is string => Boolean(id)),
    [overviewSlots],
  );
  const liveOverviewQuery = useMarketOverviewQuery(undefined, {
    enabled: isLiveApi,
    refetchInterval: intradayPollingEnabled ? 60_000 : false,
  });

  const overview = useMemo(() => {
    if (isLiveApi && liveOverviewQuery.data && (liveOverviewQuery.data.indices?.length ?? 0) > 0) {
      return adaptMarketOverview(liveOverviewQuery.data);
    }
    return demoOverview;
  }, [demoOverview, isLiveApi, liveOverviewQuery.data]);

  // 在线模式下将默认 slot 规范化匹配后端实际指数 ID（如 000001.SSE 与 CN_INDEX:000001 兼容映射）
  const normalizedSlots = useMemo(() => {
    const liveIds = overview.indices.map((i) => i.asset.asset_id);
    const liveBySymbol = new Map(overview.indices.map((i) => [i.asset.symbol, i.asset.asset_id]));
    return overviewSlots.map((slot) => {
      if (!slot) return null;
      if (liveIds.includes(slot)) return slot;
      const sym = slot.includes(":") ? slot.split(":")[1] : slot.split(".")[0];
      return liveBySymbol.get(sym) ?? slot;
    });
  }, [overview.indices, overviewSlots]);

  const indexMap = useMemo(
    () => new Map(overview.indices.map((item) => [item.asset.asset_id, item])),
    [overview.indices],
  );

  const occupiedIds = useMemo(
    () => new Set(normalizedSlots.filter((id): id is string => Boolean(id)).concat(validSlotIds)),
    [normalizedSlots, validSlotIds],
  );

  const { up_count, flat_count, down_count } = overview.breadth;
  const totalBreadth = Math.max(1, up_count + flat_count + down_count);
  const isColdLoading = isLiveApi && liveOverviewQuery.isLoading && !liveOverviewQuery.data;
  const isOverviewSyncing =
    isLiveApi && liveOverviewQuery.data?.freshness?.sync_status === "SYNCING";
  const isBreadthLoading =
    isColdLoading || (isOverviewSyncing && up_count + flat_count + down_count === 0);
  const isRefetching = isLiveApi && liveOverviewQuery.isFetching && !isColdLoading;

  const handleToggleEdit = () => {
    setIsEditing((prev) => {
      if (prev) {
        setAddingSlotIndex(null);
      }
      return !prev;
    });
  };

  return (
    <section className="surface-card relative w-full">
      <TopLoadingBar active={isLiveApi && (liveOverviewQuery.isFetching || isOverviewSyncing)} />

      {/* 第一行：两市涨平跌 + 比例条 + 两市成交额 + 右侧编辑按钮 */}
      <div className="flex h-11 items-center justify-between gap-4 border-b border-[var(--hairline)] px-4">
        {isBreadthLoading ? (
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <div className="flex shrink-0 items-center gap-3">
              <ShimmerBlock className="h-3.5 w-11" />
              <ShimmerBlock className="h-3.5 w-10" />
              <ShimmerBlock className="h-3.5 w-11" />
            </div>
            <ShimmerBlock className="hidden h-1.5 max-w-sm flex-1 rounded-full sm:block" />
            <ShimmerBlock className="hidden h-3.5 w-28 md:block" />
          </div>
        ) : (
          <div
            className={cn(
              "flex min-w-0 flex-1 items-center gap-4 transition-opacity duration-150",
              isRefetching && "opacity-75",
            )}
          >
            <div className="num-tabular flex shrink-0 items-center gap-3 text-xs">
              <span className="font-medium text-[var(--up)]">涨 {up_count}</span>
              <span className="text-[var(--flat)]">平 {flat_count}</span>
              <span className="font-medium text-[var(--down)]">跌 {down_count}</span>
            </div>

            <div className="hidden h-1.5 max-w-sm flex-1 overflow-hidden rounded-full bg-[var(--surface-muted)] sm:flex">
              <div
                style={{ width: `${(up_count / totalBreadth) * 100}%` }}
                className="bg-[var(--up)]"
              />
              <div
                style={{ width: `${(flat_count / totalBreadth) * 100}%` }}
                className="bg-[var(--flat)]/40"
              />
              <div
                style={{ width: `${(down_count / totalBreadth) * 100}%` }}
                className="bg-[var(--down)]"
              />
            </div>

            <div className="hidden items-baseline gap-1.5 text-xs md:flex">
              <span className="text-[var(--text-muted)]">两市成交</span>
              <span className="num-tabular font-semibold text-[var(--text-primary)]">
                {formatCompactAmount(overview.total_amount)}
              </span>
            </div>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setOverviewTab("indices")}
              className={cn(
                "rounded-full px-2.5 py-0.5 font-medium transition-colors",
                overviewTab === "indices"
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              指数
            </button>
            <button
              type="button"
              onClick={() => {
                setOverviewTab("heatmap");
                setIsEditing(false);
                setAddingSlotIndex(null);
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition-colors",
                overviewTab === "heatmap"
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              <Flame className="h-3 w-3" />
              <span>全市场热力图</span>
            </button>
          </div>

          {overviewTab === "indices" ? (
            <>
              {isEditing ? (
                <span className="hidden text-[11px] text-[var(--text-muted)] md:inline">
                  点击右上角移除，点击 + 添加指标
                </span>
              ) : null}
              <button
                type="button"
                onClick={handleToggleEdit}
                title={isEditing ? "保存并退出编辑" : "编辑大盘展示指标"}
                aria-label={isEditing ? "保存并退出编辑" : "编辑大盘展示指标"}
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-full transition-colors",
                  isEditing
                    ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {overviewTab === "heatmap" ? (
        <MarketIndustryHeatmap />
      ) : (
        <>
          {/* 第二行：固定 5 个等宽指标槽位 */}
          <div
            className={cn(
              "grid h-[112px] w-full grid-cols-5 transition-opacity duration-150",
              isRefetching && "opacity-75",
            )}
          >
            {isColdLoading
              ? Array.from({ length: 5 }).map((_, slotIdx) => (
                  <div
                    key={slotIdx}
                    className="relative flex h-full min-w-0 flex-col justify-between px-3.5 py-3"
                  >
                    {slotIdx > 0 ? (
                      <div
                        className="pointer-events-none absolute top-3.5 bottom-3.5 left-0 w-px bg-[var(--hairline)]"
                        aria-hidden="true"
                      />
                    ) : null}
                    <div className="flex items-center justify-between gap-2">
                      <ShimmerBlock className="h-3.5 w-16" />
                      <ShimmerBlock className="hidden h-3 w-12 xl:block" />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <ShimmerBlock className="h-5 w-20" />
                      <ShimmerBlock className="h-4 w-12 rounded-full" />
                    </div>
                    <ShimmerBlock className="h-6 w-full rounded" />
                  </div>
                ))
              : normalizedSlots.map((assetId, slotIdx) => {
                  const item = assetId ? indexMap.get(assetId) : undefined;

                  return (
                    <div key={slotIdx} className="relative flex h-full min-w-0 flex-col">
                      {slotIdx > 0 ? (
                        <div
                          className="pointer-events-none absolute top-3.5 bottom-3.5 left-0 w-px bg-[var(--hairline)]"
                          aria-hidden="true"
                        />
                      ) : null}

                      {item && !isEditing ? (
                        <Link
                          href={`/asset/${encodeURIComponent(item.asset.asset_id)}`}
                          className={cn(
                            "group flex h-full min-w-0 flex-1 flex-col justify-between border-0 bg-transparent px-3.5 py-3 transition-colors hover:bg-[var(--surface-muted)]/35",
                            slotIdx === 0 && "rounded-bl-[var(--radius-card)]",
                            slotIdx === 4 && "rounded-br-[var(--radius-card)]",
                          )}
                        >
                          <OverviewSlotContent
                            item={item}
                            isSparklineSyncing={isOverviewSyncing && item.sparkline.length < 2}
                          />
                        </Link>
                      ) : null}

                      {item && isEditing ? (
                        <div className="relative flex h-full min-w-0 flex-1 flex-col justify-between border-0 bg-transparent px-3.5 py-3">
                          <button
                            type="button"
                            onClick={() => clearOverviewSlot(slotIdx)}
                            title={`移除${item.asset.name}`}
                            aria-label={`移除${item.asset.name}`}
                            className="absolute top-2 right-2 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                          <OverviewSlotContent
                            item={item}
                            reserveCloseSpace
                            isSparklineSyncing={isOverviewSyncing && item.sparkline.length < 2}
                          />
                        </div>
                      ) : null}

                      {!item && isEditing ? (
                        <div className="relative flex h-full w-full items-center justify-center">
                          <button
                            type="button"
                            onClick={() =>
                              setAddingSlotIndex((prev) => (prev === slotIdx ? null : slotIdx))
                            }
                            title="添加展示指标"
                            aria-label="添加展示指标"
                            className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface-muted)]/50 text-[var(--text-muted)] transition-colors hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]"
                          >
                            <Plus className="h-4 w-4" />
                          </button>

                          {addingSlotIndex === slotIdx ? (
                            <>
                              <div
                                className="fixed inset-0 z-20"
                                onClick={() => setAddingSlotIndex(null)}
                                aria-hidden="true"
                              />
                              <div
                                style={{ boxShadow: "var(--shadow-floating)" }}
                                className={cn(
                                  "absolute top-[calc(100%-8px)] z-30 w-64 rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-2.5 text-xs",
                                  slotIdx >= 3 ? "right-2" : "left-2",
                                )}
                              >
                                <div className="mb-1.5 px-2 text-[11px] font-semibold text-[var(--text-muted)]">
                                  选择要添加的指标
                                </div>
                                <div className="max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
                                  {overview.indices.map(({ asset, quote }) => {
                                    const occupied = occupiedIds.has(asset.asset_id);
                                    return (
                                      <button
                                        key={asset.asset_id}
                                        type="button"
                                        disabled={occupied}
                                        onClick={() => {
                                          setOverviewSlot(slotIdx, asset.asset_id);
                                          setAddingSlotIndex(null);
                                        }}
                                        className={cn(
                                          "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                                          occupied
                                            ? "cursor-not-allowed opacity-45"
                                            : "hover:bg-[var(--surface-muted)]",
                                        )}
                                      >
                                        <div className="flex min-w-0 items-center gap-1.5">
                                          <span className="truncate font-medium text-[var(--text-primary)]">
                                            {asset.name}
                                          </span>
                                          <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                                            {asset.symbol}
                                          </span>
                                        </div>
                                        <span
                                          className={cn(
                                            "num-tabular shrink-0 text-[11px]",
                                            occupied
                                              ? "text-[var(--text-muted)]"
                                              : getDeltaTextClass(quote.change_pct),
                                          )}
                                        >
                                          {occupied ? "已展示" : formatSignedPct(quote.change_pct)}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </>
                          ) : null}
                        </div>
                      ) : null}

                      {!item && !isEditing ? (
                        <div className="h-full w-full" aria-hidden="true" />
                      ) : null}
                    </div>
                  );
                })}
          </div>
        </>
      )}
    </section>
  );
}
