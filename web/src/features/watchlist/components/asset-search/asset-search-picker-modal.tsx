"use client";

import { Check, Plus, Search, X } from "lucide-react";
import type { ReactNode } from "react";

import {
  InlineSpinner,
  ShimmerBlock,
  TopLoadingBar,
  useDelayedLoading,
} from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import {
  formatAssetPrice,
  formatSignedPct,
  getAssetTypeLabel,
  getDeltaBadgeClass,
} from "../../format";
import {
  SEARCH_ROW_HEIGHT_PX,
  SEARCH_VIEWPORT_HEIGHT_PX,
  type SearchCandidate,
  type SearchTypeFilter,
  useAssetSearchList,
} from "./use-asset-search-list";

const ALL_TYPE_OPTIONS: SegmentedOption<SearchTypeFilter>[] = [
  { value: "ALL", label: "全部" },
  { value: "STOCK", label: "股票" },
  { value: "ETF", label: "ETF" },
  { value: "INDEX", label: "指数" },
];

export interface AssetSearchPickerModalProps {
  open: boolean;
  onClose: () => void;
  placeholder?: string;
  hintText?: string;
  allowedTypes?: SearchTypeFilter[];
  initialTypeFilter?: SearchTypeFilter;
  excludeAssetIds?: string[];
  selectedAssetIds?: string[];
  maxSelect?: number;
  errorBanner?: string | null;
  presetSlot?: ReactNode;
  footerSlot?: (ctx: {
    results: SearchCandidate[];
    assetGroupIdsMap: Map<string, number[]>;
  }) => ReactNode;
  renderRowActions?: (ctx: {
    candidate: SearchCandidate;
    assetGroupIdsMap: Map<string, number[]>;
    isSelected: boolean;
  }) => ReactNode;
  onSelectCandidate: (candidate: SearchCandidate) => void;
  onResetSelection?: () => void;
}

function AssetSearchPickerBody({
  onClose,
  placeholder = "搜索代码 / 简称 / 拼音（如 600519、茅台、gzmt、510300）",
  hintText = "↑↓ 选择 · Enter 确认",
  allowedTypes,
  initialTypeFilter,
  excludeAssetIds,
  selectedAssetIds,
  maxSelect,
  errorBanner,
  presetSlot,
  footerSlot,
  renderRowActions,
  onSelectCandidate,
  onResetSelection,
}: Omit<AssetSearchPickerModalProps, "open">) {
  const typeOptions = allowedTypes
    ? ALL_TYPE_OPTIONS.filter((opt) => allowedTypes.includes(opt.value))
    : ALL_TYPE_OPTIONS;
  const resolvedInitialType: SearchTypeFilter = initialTypeFilter ?? typeOptions[0]?.value ?? "ALL";

  const list = useAssetSearchList({
    initialTypeFilter: resolvedInitialType,
    excludeAssetIds,
  });

  const selectedSet = new Set(selectedAssetIds ?? []);
  const reachedMax = maxSelect !== undefined && selectedSet.size >= maxSelect;
  const showDelayedSpinner = useDelayedLoading(list.isSearchingLive, 200);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      list.moveActiveIndex(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      list.moveActiveIndex(-1);
    } else if (event.key === "Enter" && list.results[list.safeIndex]) {
      event.preventDefault();
      const target = list.results[list.safeIndex];
      if (!selectedSet.has(target.asset.asset_id) && reachedMax) return;
      onSelectCandidate(target);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div
      style={{
        borderRadius: "var(--radius-xl)",
        boxShadow: "var(--shadow-floating)",
      }}
      className="relative z-10 w-full max-w-xl overflow-hidden border border-[var(--hairline)] bg-[var(--surface-elevated)]"
    >
      <TopLoadingBar active={list.isSearchingLive} className="rounded-t-[var(--radius-xl)]" />

      <div className="flex items-center gap-3 border-b border-[var(--hairline)] px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
        <input
          autoFocus
          type="text"
          value={list.query}
          onChange={(e) => {
            list.setQuery(e.target.value);
            list.resetScrollPosition();
            onResetSelection?.();
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
        />
        {showDelayedSpinner ? <InlineSpinner label="正在检索标的" /> : null}
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          aria-label="关闭搜索"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center justify-between border-b border-[var(--hairline)] bg-[var(--surface-muted)] px-4 py-2">
        {typeOptions.length > 1 ? (
          <SegmentedControl
            size="sm"
            options={typeOptions}
            value={list.typeFilter}
            onChange={(val) => {
              list.setTypeFilter(val);
              list.resetScrollPosition();
              onResetSelection?.();
            }}
          />
        ) : (
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            {typeOptions[0]?.label ?? "股票"}全市场检索
            {maxSelect !== undefined ? `（已选 ${selectedSet.size}/${maxSelect}）` : ""}
          </span>
        )}
        <span className="text-[11px] text-[var(--text-muted)]">{hintText}</span>
      </div>

      {presetSlot ? (
        <div className="border-b border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-4 py-2.5">
          {presetSlot}
        </div>
      ) : null}

      {errorBanner ? (
        <div className="border-b border-[var(--hairline)] bg-rose-500/10 px-4 py-1.5 text-[11px] text-rose-600 dark:text-rose-400">
          {errorBanner}
        </div>
      ) : null}

      <div
        ref={list.listViewportRef}
        onScroll={list.handleViewportScroll}
        style={{ height: `${SEARCH_VIEWPORT_HEIGHT_PX}px` }}
        className="overflow-y-auto px-2 py-1.5"
      >
        {list.isLoadingLive ? (
          <div className="space-y-1.5 p-1">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex h-11 items-center justify-between gap-3 rounded-xl px-3"
              >
                <div className="flex items-center gap-2.5">
                  <ShimmerBlock className="h-4 w-20" />
                  <ShimmerBlock className="h-3.5 w-14" />
                  <ShimmerBlock className="h-4 w-10 rounded" />
                </div>
                <ShimmerBlock className="h-6 w-16 rounded-full" />
              </div>
            ))}
          </div>
        ) : list.results.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            未找到匹配标的，请尝试其他代码或拼音缩写
          </div>
        ) : (
          <div style={{ height: `${list.totalHeight}px` }} className="relative w-full">
            {list.visibleSlice.map((candidate, offsetIdx) => {
              const idx = list.startIdx + offsetIdx;
              const { asset, quote } = candidate;
              const isSelected = selectedSet.has(asset.asset_id);
              const disabledRow = !isSelected && reachedMax;
              const active = idx === list.safeIndex;

              return (
                <div
                  key={asset.asset_id}
                  onMouseEnter={() => list.setActiveIndex(idx)}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    height: `${SEARCH_ROW_HEIGHT_PX}px`,
                    transform: `translateY(${idx * SEARCH_ROW_HEIGHT_PX}px)`,
                  }}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl px-3 transition-colors",
                    active ? "bg-[var(--surface-muted)]" : "hover:bg-[var(--surface-muted)]/60",
                  )}
                >
                  <button
                    type="button"
                    disabled={disabledRow}
                    onClick={() => onSelectCandidate(candidate)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span className="font-mono-code w-16 shrink-0 text-xs font-medium text-[var(--text-secondary)]">
                      {asset.symbol}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{asset.name}</span>
                        <span className="shrink-0 rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                          {getAssetTypeLabel(asset.asset_type)}
                        </span>
                        {asset.industry_name ? (
                          <span className="hidden truncate text-[11px] text-[var(--text-muted)] sm:inline">
                            {asset.industry_name}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {quote ? (
                      <div className="num-tabular flex shrink-0 items-center gap-2 text-right">
                        <span className="text-xs font-medium">
                          {formatAssetPrice(quote.close, asset.asset_type)}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-medium",
                            getDeltaBadgeClass(quote.change_pct),
                          )}
                        >
                          {formatSignedPct(quote.change_pct)}
                        </span>
                      </div>
                    ) : null}
                  </button>

                  {renderRowActions ? (
                    renderRowActions({
                      candidate,
                      assetGroupIdsMap: list.assetGroupIdsMap,
                      isSelected,
                    })
                  ) : (
                    <button
                      type="button"
                      disabled={disabledRow}
                      onClick={() => onSelectCandidate(candidate)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                          : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]",
                      )}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>已选</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" />
                          <span>选择</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {footerSlot
        ? footerSlot({ results: list.results, assetGroupIdsMap: list.assetGroupIdsMap })
        : null}

      <div className="num-tabular flex items-center justify-between border-t border-[var(--hairline)] bg-[var(--surface-muted)]/40 px-4 py-2 text-[11px] text-[var(--text-muted)]">
        <span>
          已加载 {list.results.length} / {list.totalCount} 只标的
        </span>
        <div className="flex items-center gap-2">
          {list.isFetchingNextPage ? (
            <span className="inline-flex items-center gap-1.5">
              <InlineSpinner className="h-3 w-3" label="加载更多标的" />
              <span>向下加载更多中...</span>
            </span>
          ) : list.hasNextPage ? (
            <button
              type="button"
              onClick={list.fetchNextPage}
              className="hover:text-[var(--text-primary)] hover:underline"
            >
              继续下滑或点击加载更多
            </button>
          ) : list.results.length > 0 ? (
            <span>已展示全部标的</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * 全站通用标的检索与选择弹窗（复用于顶栏 Ctrl+K、K 线叠加对比、同业横向对标）。
 */
export function AssetSearchPickerModal(props: AssetSearchPickerModalProps) {
  if (!props.open) return null;
  const { open: _open, ...rest } = props;
  void _open;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={props.onClose}
        aria-hidden="true"
      />
      <AssetSearchPickerBody {...rest} />
    </div>
  );
}
