"use client";

import { ArrowRight, Check, Plus, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import {
  formatAssetPrice,
  formatSignedPct,
  getAssetTypeLabel,
  getDeltaBadgeClass,
} from "../format";
import { DEMO_ASSET_SEEDS, type AssetType } from "../mock-data";
import { useWatchlistDemoStore } from "../use-watchlist-demo-store";

type SearchTypeFilter = "ALL" | AssetType;

const TYPE_FILTER_OPTIONS: SegmentedOption<SearchTypeFilter>[] = [
  { value: "ALL", label: "全部" },
  { value: "STOCK", label: "股票" },
  { value: "ETF", label: "ETF" },
  { value: "INDEX", label: "指数" },
];

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

function GlobalSearchBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const groups = useWatchlistDemoStore((s) => s.groups);
  const setAssetGroups = useWatchlistDemoStore((s) => s.setAssetGroups);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter>("ALL");
  const [activeIndex, setActiveIndex] = useState(0);
  const [pickingAssetId, setPickingAssetId] = useState<string | null>(null);
  const [draftGroupIds, setDraftGroupIds] = useState<number[]>([]);

  const assetGroupIdsMap = useMemo(() => {
    const map = new Map<string, number[]>();
    groups.forEach((g) => {
      g.asset_ids.forEach((id) => {
        const list = map.get(id);
        if (list) list.push(g.id);
        else map.set(id, [g.id]);
      });
    });
    return map;
  }, [groups]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DEMO_ASSET_SEEDS.filter((seed) => {
      if (typeFilter !== "ALL" && seed.asset.asset_type !== typeFilter) return false;
      if (!q) return true;
      return (
        seed.asset.symbol.toLowerCase().includes(q) ||
        seed.asset.name.toLowerCase().includes(q) ||
        seed.asset.pinyin.toLowerCase().includes(q)
      );
    }).slice(0, 12);
  }, [query, typeFilter]);

  const safeIndex = Math.min(activeIndex, Math.max(0, results.length - 1));

  const navigateToAsset = (assetId: string) => {
    onClose();
    router.push(`/asset/${encodeURIComponent(assetId)}`);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => Math.min(results.length - 1, prev + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (event.key === "Enter" && results[safeIndex]) {
      event.preventDefault();
      navigateToAsset(results[safeIndex].asset.asset_id);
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
      <div className="flex items-center gap-3 border-b border-[var(--hairline)] px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
        <input
          autoFocus
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="搜索代码 / 简称 / 拼音（如 600519、茅台、gzmt、510300）"
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
        />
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
        <SegmentedControl
          size="sm"
          options={TYPE_FILTER_OPTIONS}
          value={typeFilter}
          onChange={(val) => {
            setTypeFilter(val);
            setActiveIndex(0);
          }}
        />
        <span className="text-[11px] text-[var(--text-muted)]">↑↓ 选择 · Enter 直达详细页</span>
      </div>

      <div className="max-h-80 overflow-y-auto p-2">
        {results.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            未找到匹配标的，请尝试其他代码或拼音缩写
          </div>
        ) : (
          results.map((seed, idx) => {
            const { asset, quote } = seed;
            const memberGroupIds = assetGroupIdsMap.get(asset.asset_id) ?? [];
            const inWatchlist = memberGroupIds.length > 0;
            const isPicking = pickingAssetId === asset.asset_id;
            const active = idx === safeIndex;

            const toggleDraftGroup = (groupId: number) => {
              setDraftGroupIds((prev) =>
                prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId],
              );
            };

            return (
              <div
                key={asset.asset_id}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  "rounded-xl px-3 py-2.5 transition-colors",
                  active || isPicking
                    ? "bg-[var(--surface-muted)]"
                    : "hover:bg-[var(--surface-muted)]/60",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => navigateToAsset(asset.asset_id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="font-mono-code w-16 shrink-0 text-xs font-medium text-[var(--text-secondary)]">
                      {asset.symbol}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{asset.name}</span>
                        <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                          {getAssetTypeLabel(asset.asset_type)}
                        </span>
                        {asset.industry_name ? (
                          <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
                            {asset.industry_name}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="num-tabular flex items-center gap-2 text-right">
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
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (isPicking) {
                          setPickingAssetId(null);
                        } else {
                          setDraftGroupIds(memberGroupIds);
                          setPickingAssetId(asset.asset_id);
                        }
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                        isPicking
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                          : inWatchlist
                            ? "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                            : "border-[var(--accent)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]",
                      )}
                    >
                      {inWatchlist ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>已选 {memberGroupIds.length} 组</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" />
                          <span>自选</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToAsset(asset.asset_id)}
                      className="rounded-full p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      aria-label="进入详情"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isPicking ? (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {inWatchlist ? "所属分组：" : "请先选择要加入的分组："}
                      </span>
                      {groups.map((g) => {
                        const checked = draftGroupIds.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => toggleDraftGroup(g.id)}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                              checked
                                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                                : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                            )}
                          >
                            {checked ? <Check className="h-2.5 w-2.5" /> : null}
                            <span>{g.name}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPickingAssetId(null)}
                        className="rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={!inWatchlist && draftGroupIds.length === 0}
                        onClick={() => {
                          setAssetGroups(asset.asset_id, draftGroupIds);
                          setPickingAssetId(null);
                        }}
                        className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-foreground)] transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {inWatchlist ? "保存分组" : "确认加入"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/**
 * 顶栏 Ctrl+K 全局标搜索与快捷加自选弹窗。
 */
export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <GlobalSearchBody onClose={onClose} />
    </div>
  );
}
