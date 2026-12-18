"use client";

import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { adaptWatchlistQueryResponse } from "../../api/adapters";
import { useWatchlistQuery } from "../../api/hooks";
import { formatAssetPrice, formatSignedPct, getDeltaTextClass } from "../../format";
import { findAssetSeed, type AssetType, type WatchlistGroup } from "../../mock-data";
import { useWatchlistDemoStore } from "../../use-watchlist-demo-store";

interface SwitcherItem {
  assetId: string;
  symbol: string;
  name: string;
  assetType: AssetType;
  close: string | null;
  changePct: string | null;
}

interface AssetWatchlistSwitcherProps {
  currentAssetId: string;
  groups: WatchlistGroup[];
  memberGroupIds: number[];
  isLiveApi: boolean;
  disabledShortcuts?: boolean;
}

/**
 * 标的详情页顶部「上一只 / 下拉选股 / 下一只」自选巡检快捷切换条（支持 `[` `]` / `Alt+↑↓` 秒切）。
 */
export function AssetWatchlistSwitcher({
  currentAssetId,
  groups,
  memberGroupIds,
  isLiveApi,
  disabledShortcuts = false,
}: AssetWatchlistSwitcherProps) {
  const router = useRouter();
  const demoGroups = useWatchlistDemoStore((s) => s.groups);
  const detailSwitcherGroupId = useWatchlistDemoStore((s) => s.detailSwitcherGroupId);
  const setDetailSwitcherGroupId = useWatchlistDemoStore((s) => s.setDetailSwitcherGroupId);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const selectedGroupId = useMemo<number | null>(() => {
    if (detailSwitcherGroupId === null) return null;
    if (
      detailSwitcherGroupId !== undefined &&
      (groups.length === 0 || groups.some((g) => g.id === detailSwitcherGroupId))
    ) {
      return detailSwitcherGroupId;
    }
    return memberGroupIds[0] ?? groups[0]?.id ?? null;
  }, [detailSwitcherGroupId, groups, memberGroupIds]);

  const queryPayload = useMemo(
    () => ({
      watchlist_id: selectedGroupId,
      only_triggered_alerts: false,
      metrics: [] as string[],
      filters: [],
      sort_by: "sort_order",
      sort_order: "asc" as const,
      include_intraday: false,
    }),
    [selectedGroupId],
  );

  const liveListQuery = useWatchlistQuery(queryPayload, {
    enabled: isLiveApi,
    refetchInterval: false,
  });

  const items = useMemo<SwitcherItem[]>(() => {
    if (isLiveApi) {
      if (!liveListQuery.data) return [];
      const adapted = adaptWatchlistQueryResponse(liveListQuery.data);
      return adapted.rows.map(({ row, hasQuote }) => ({
        assetId: row.asset.asset_id,
        symbol: row.asset.symbol,
        name: row.asset.name,
        assetType: row.asset.asset_type,
        close: hasQuote ? row.quote.close : null,
        changePct: hasQuote ? row.quote.change_pct : null,
      }));
    }

    const assetIds =
      selectedGroupId === null
        ? Array.from(new Set(demoGroups.flatMap((g) => g.asset_ids)))
        : (demoGroups.find((g) => g.id === selectedGroupId)?.asset_ids ?? []);

    return assetIds
      .map((id) => findAssetSeed(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((seed) => ({
        assetId: seed.asset.asset_id,
        symbol: seed.asset.symbol,
        name: seed.asset.name,
        assetType: seed.asset.asset_type,
        close: seed.quote.close,
        changePct: seed.quote.change_pct,
      }));
  }, [demoGroups, isLiveApi, liveListQuery.data, selectedGroupId]);

  const currentIdx = useMemo(
    () => items.findIndex((item) => item.assetId === currentAssetId),
    [currentAssetId, items],
  );

  const prevItem = useMemo(() => {
    if (items.length === 0) return null;
    if (items.length === 1 && currentIdx === 0) return null;
    if (currentIdx === -1) return items[items.length - 1];
    return items[(currentIdx - 1 + items.length) % items.length];
  }, [currentIdx, items]);

  const nextItem = useMemo(() => {
    if (items.length === 0) return null;
    if (items.length === 1 && currentIdx === 0) return null;
    if (currentIdx === -1) return items[0];
    return items[(currentIdx + 1) % items.length];
  }, [currentIdx, items]);

  const navigateToAsset = (target: SwitcherItem | null) => {
    if (!target || target.assetId === currentAssetId) return;
    setOpen(false);
    router.push(`/asset/${encodeURIComponent(target.assetId)}`);
  };

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    return () => window.removeEventListener("mousedown", handleOutside);
  }, [open]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        return;
      }
      if (disabledShortcuts || items.length === 0 || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === "[" || (event.altKey && event.key === "ArrowUp")) {
        if (prevItem) {
          event.preventDefault();
          setOpen(false);
          router.push(`/asset/${encodeURIComponent(prevItem.assetId)}`);
        }
      } else if (event.key === "]" || (event.altKey && event.key === "ArrowDown")) {
        if (nextItem) {
          event.preventDefault();
          setOpen(false);
          router.push(`/asset/${encodeURIComponent(nextItem.assetId)}`);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [disabledShortcuts, items.length, nextItem, open, prevItem, router]);

  if (items.length === 0 && groups.length === 0) return null;

  const activeGroupName =
    selectedGroupId === null
      ? "全部自选"
      : (groups.find((g) => g.id === selectedGroupId)?.name ?? "自选");

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <div className="inline-flex items-center rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)]/70 p-0.5 text-[11px] text-[var(--text-secondary)]">
        <button
          type="button"
          onClick={() => navigateToAsset(prevItem)}
          disabled={!prevItem}
          title={prevItem ? `上一只：${prevItem.name}（[ 或 Alt+↑）` : "当前分组暂无上一只"}
          aria-label="上一只自选标的"
          className="inline-flex h-5 w-5 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title="展开自选快速切换列表（快捷键 [ 上一只 / ] 下一只）"
          className="num-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
        >
          <span className="max-w-[76px] truncate">{activeGroupName}</span>
          <span className="text-[10px] text-[var(--text-muted)]">
            {currentIdx >= 0 ? `${currentIdx + 1}/${items.length}` : items.length}
          </span>
          <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
        </button>

        <button
          type="button"
          onClick={() => navigateToAsset(nextItem)}
          disabled={!nextItem}
          title={nextItem ? `下一只：${nextItem.name}（] 或 Alt+↓）` : "当前分组暂无下一只"}
          aria-label="下一只自选标的"
          className="inline-flex h-5 w-5 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {open ? (
        <div className="surface-card absolute top-full left-0 z-40 mt-1.5 w-72 overflow-hidden p-2 shadow-[var(--shadow-m)]">
          <div className="mb-1.5 flex flex-wrap gap-1 border-b border-[var(--hairline)] pb-1.5">
            <button
              type="button"
              onClick={() => setDetailSwitcherGroupId(null)}
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors",
                selectedGroupId === null
                  ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              全部自选
            </button>
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setDetailSwitcherGroupId(g.id)}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors",
                  selectedGroupId === g.id
                    ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                    : "bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {g.name}
              </button>
            ))}
          </div>

          <div className="max-h-64 space-y-0.5 overflow-y-auto pr-0.5">
            {isLiveApi && liveListQuery.isLoading ? (
              <div className="py-5 text-center text-[11px] text-[var(--text-muted)]">
                加载自选列表中...
              </div>
            ) : items.length === 0 ? (
              <div className="py-5 text-center text-[11px] text-[var(--text-muted)]">
                当前分组暂无标的
              </div>
            ) : (
              items.map((item) => {
                const active = item.assetId === currentAssetId;
                return (
                  <button
                    key={item.assetId}
                    type="button"
                    onClick={() => navigateToAsset(item)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                      active
                        ? "bg-[var(--accent)]/10 text-[var(--text-primary)]"
                        : "hover:bg-[var(--surface-muted)]",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Check
                        className={cn(
                          "h-3 w-3 shrink-0",
                          active ? "text-[var(--accent)] opacity-100" : "opacity-0",
                        )}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{item.name}</div>
                        <div className="font-mono-code text-[10px] text-[var(--text-muted)]">
                          {item.symbol}
                        </div>
                      </div>
                    </div>

                    <div className="num-tabular shrink-0 text-right text-[11px]">
                      <div className="font-medium text-[var(--text-primary)]">
                        {item.close ? formatAssetPrice(item.close, item.assetType) : "--"}
                      </div>
                      <div className={cn("text-[10px]", getDeltaTextClass(item.changePct))}>
                        {formatSignedPct(item.changePct)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="mt-1.5 border-t border-[var(--hairline)] pt-1 text-center text-[10px] text-[var(--text-muted)]">
            快捷键：[ / Alt+↑ 上一只 · ] / Alt+↓ 下一只
          </div>
        </div>
      ) : null}
    </div>
  );
}
