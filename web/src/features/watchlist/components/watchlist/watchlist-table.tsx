"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, BellRing, SlidersHorizontal, Trash2 } from "lucide-react";
import Link from "next/link";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { ShimmerBlock } from "@/components/ui/loading-feedback";
import { WATCHLIST_METRIC_TO_GLOSSARY } from "@/lib/glossary";
import { cn } from "@/lib/utils";

import { getAssetTypeLabel } from "../../format";
import type { WatchlistRow } from "../../mock-data";
import { DraggableTagStrip } from "../asset-tag-strip";
import type { AlertPopoverState } from "./triggered-alerts-popover";
import { renderWatchlistCell, type WatchlistColumnDef } from "./watchlist-columns";

interface WatchlistTableProps {
  rows: Array<{
    row: WatchlistRow;
    sparkline: number[];
    hasQuote?: boolean;
    isSparklineLoading?: boolean;
  }>;
  fittedColumns: WatchlistColumnDef[];
  enabledColumnsCount: number;
  sortBy: string;
  sortOrder: "asc" | "desc";
  activeGroupId: number | null;
  alertPopover: AlertPopoverState | null;
  isLoading?: boolean;
  isFetching?: boolean;
  isSyncing?: boolean;
  sparklineTotalSlots?: number;
  onToggleSort: (colKey: string) => void;
  onToggleAlertPopover: (next: AlertPopoverState | null) => void;
  onOpenMetaDrawer: (assetId: string) => void;
  onRemoveAsset: (assetId: string) => void;
}

/**
 * 自选标的列表与动态优先级自适应表格。
 */
export function WatchlistTable({
  rows,
  fittedColumns,
  enabledColumnsCount,
  sortBy,
  sortOrder,
  activeGroupId,
  alertPopover,
  isLoading = false,
  isFetching = false,
  isSyncing = false,
  sparklineTotalSlots,
  onToggleSort,
  onToggleAlertPopover,
  onOpenMetaDrawer,
  onRemoveAsset,
}: WatchlistTableProps) {
  const showSkeleton = isLoading && rows.length === 0;
  const showSoftDim = isFetching && rows.length > 0;
  return (
    <>
      <div className="w-full overflow-x-hidden">
        <table className="w-full table-auto border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--hairline)] bg-[var(--surface-muted)]/60 text-[11px] font-medium text-[var(--text-muted)]">
              <th className="px-4 py-2.5">标的</th>

              {fittedColumns.map((col) => {
                const glossaryKey = WATCHLIST_METRIC_TO_GLOSSARY[col.id];
                if (!col.sortable) {
                  return (
                    <th
                      key={col.id}
                      className="w-20 px-2 py-2.5 text-center whitespace-nowrap sm:w-24"
                    >
                      <span className="inline-flex items-center justify-center">
                        {col.label}
                        {glossaryKey ? <GlossaryTip termKey={glossaryKey} size="xs" /> : null}
                      </span>
                    </th>
                  );
                }
                return (
                  <th key={col.id} className="px-2.5 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => onToggleSort(col.id)}
                        className="inline-flex items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                      >
                        <span>{col.label}</span>
                        {sortBy === col.id ? (
                          sortOrder === "asc" ? (
                            <ArrowUp className="h-3 w-3 text-[var(--text-primary)]" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-[var(--text-primary)]" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40" />
                        )}
                      </button>
                      {glossaryKey ? <GlossaryTip termKey={glossaryKey} size="xs" /> : null}
                    </div>
                  </th>
                );
              })}

              <th className="w-[84px] px-3 py-2.5 text-right whitespace-nowrap">操作</th>
            </tr>
          </thead>

          <tbody
            className={cn(
              "divide-y divide-[var(--hairline)] transition-opacity duration-150",
              showSoftDim && "opacity-70",
            )}
          >
            {showSkeleton ? (
              Array.from({ length: 6 }).map((_, rowIdx) => (
                <tr key={rowIdx} style={{ minHeight: "var(--row-height)" }}>
                  <td className="px-4 py-2.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <ShimmerBlock className="h-4 w-20" />
                        <ShimmerBlock className="hidden h-3.5 w-8 sm:block" />
                      </div>
                      <ShimmerBlock className="h-3 w-14" />
                    </div>
                  </td>
                  {fittedColumns.map((col) =>
                    col.id === "sparkline" ? (
                      <td key={col.id} className="px-2 py-2.5">
                        <ShimmerBlock className="mx-auto h-5 w-16 rounded" />
                      </td>
                    ) : (
                      <td key={col.id} className="px-2.5 py-2.5 text-right">
                        <ShimmerBlock className="ml-auto h-3.5 w-14" />
                      </td>
                    ),
                  )}
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <ShimmerBlock className="h-7 w-7 rounded-full" />
                      <ShimmerBlock className="h-7 w-7 rounded-full" />
                    </div>
                  </td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td
                  colSpan={2 + fittedColumns.length}
                  className="px-4 py-12 text-center text-xs text-[var(--text-muted)]"
                >
                  当前分组或筛选条件下暂无符合标的（可通过顶部搜标的胶囊或 Ctrl+K 快速添加）
                </td>
              </tr>
            ) : (
              rows.map(({ row, sparkline, hasQuote, isSparklineLoading }) => {
                const { asset, meta, triggered_alerts } = row;

                return (
                  <tr
                    key={asset.asset_id}
                    style={{ minHeight: "var(--row-height)" }}
                    className="transition-colors hover:bg-[var(--surface-muted)]/60"
                  >
                    {/* 1. 标的（名称/代码可点击进详情 + 标签独立新行带指示箭头可拖动 + 铃铛触发浮卡） */}
                    <td className="px-4 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/asset/${encodeURIComponent(asset.asset_id)}`}
                            className="group/link block"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-semibold text-[var(--text-primary)] group-hover/link:underline">
                                {asset.name}
                              </span>
                              <span className="hidden shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] sm:inline">
                                {getAssetTypeLabel(asset.asset_type)}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                              <span className="font-mono-code">{asset.symbol}</span>
                              {asset.industry_name ? (
                                <span className="hidden max-w-[84px] truncate rounded bg-[var(--surface-muted)]/70 px-1 py-px text-[10px] text-[var(--text-secondary)] md:inline">
                                  {asset.industry_name}
                                </span>
                              ) : null}
                            </div>
                          </Link>
                          {meta.tags.length > 0 ? (
                            <DraggableTagStrip
                              tags={meta.tags}
                              className="mt-1.5 max-w-[168px] sm:max-w-[208px]"
                            />
                          ) : null}
                        </div>

                        {triggered_alerts.length > 0 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (alertPopover?.assetId === asset.asset_id) {
                                onToggleAlertPopover(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const cardW = 340;
                              const cardH = 260;
                              const left = Math.max(
                                12,
                                Math.min(rect.left, window.innerWidth - cardW - 12),
                              );
                              const openAbove =
                                rect.bottom + cardH > window.innerHeight - 16 && rect.top > cardH;
                              const top = openAbove
                                ? Math.max(12, rect.top - cardH)
                                : Math.min(rect.bottom + 8, window.innerHeight - 240);
                              onToggleAlertPopover({ assetId: asset.asset_id, top, left });
                            }}
                            title="查看全部触发提醒详情"
                            aria-label={`查看 ${asset.name} ${triggered_alerts.length} 条触发提醒`}
                            className={cn(
                              "mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-600 transition-colors hover:bg-amber-500/25 dark:text-amber-400",
                              alertPopover?.assetId === asset.asset_id &&
                                "ring-1 ring-amber-500/60",
                            )}
                          >
                            <BellRing className="h-2.5 w-2.5" />
                            <span className="num-tabular">{triggered_alerts.length}</span>
                          </button>
                        ) : null}
                      </div>
                    </td>

                    {/* 2..N 按当前优先级顺序且适配空间预算的列 */}
                    {fittedColumns.map((col) =>
                      renderWatchlistCell(col, row, sparkline, {
                        hasQuote,
                        isSparklineLoading: Boolean(
                          isSparklineLoading || (isSyncing && sparkline.length < 2),
                        ),
                        sparklineTotalSlots,
                      }),
                    )}

                    {/* 末尾：操作（始终保留并展示两个操作按钮） */}
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenMetaDrawer(asset.asset_id);
                          }}
                          title="观测锚点与提醒设定"
                          aria-label="观测设定"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveAsset(asset.asset_id);
                          }}
                          title={activeGroupId !== null ? "从当前分组移出" : "移出全部自选"}
                          aria-label={activeGroupId !== null ? "从当前分组移出" : "移出全部自选"}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-[var(--radius-card)] border-t border-[var(--hairline)] px-4 py-2.5 text-[11px] text-[var(--text-muted)]">
        <span>
          共 {rows.length} 只标的 · 当前显示 {fittedColumns.length}/{enabledColumnsCount}{" "}
          个自选列（可在右上角「列」中拖动调整优先级）
        </span>
        <span>点击标的名称或分时图查看详细页 · 可拖动标签或点箭头快速滑动</span>
      </div>
    </>
  );
}
