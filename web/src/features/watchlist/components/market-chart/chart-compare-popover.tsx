"use client";

import { Plus, Search, X } from "lucide-react";
import { useState } from "react";

import { useAssetSearchQuery, useBackendAvailability } from "../../api/hooks";
import { DEMO_ASSET_SEEDS } from "../../mock-data";

export interface CompareTargetSpec {
  assetId: string;
  name: string;
  symbol: string;
  color: string;
}

const COMPARE_COLORS = ["#ec4899", "#10b981"];

const PRESET_BENCHMARKS: Array<{ assetId: string; name: string; symbol: string }> = [
  { assetId: "000001.SSE", name: "上证指数", symbol: "000001" },
  { assetId: "000300.SSE", name: "沪深300", symbol: "000300" },
  { assetId: "399006.SZSE", name: "创业板指", symbol: "399006" },
];

interface ChartComparePopoverProps {
  currentAssetId: string;
  targets: CompareTargetSpec[];
  onAddTarget: (spec: CompareTargetSpec) => void;
  onRemoveTarget: (assetId: string) => void;
  onClose: () => void;
}

/**
 * 标的对比叠加选择器（快捷指数预设 + 全市场检索，最多叠加 2 个对比标的）。
 */
export function ChartComparePopover({
  currentAssetId,
  targets,
  onAddTarget,
  onRemoveTarget,
  onClose,
}: ChartComparePopoverProps) {
  const [keyword, setKeyword] = useState("");
  const { isLiveApi } = useBackendAvailability();
  const trimmed = keyword.trim();

  const searchQuery = useAssetSearchQuery(trimmed, "ALL", isLiveApi && trimmed.length >= 1);

  const searchCandidates: Array<{ assetId: string; name: string; symbol: string }> = isLiveApi
    ? (searchQuery.data?.items ?? []).slice(0, 8).map((it) => ({
        assetId: it.asset_id,
        name: it.name,
        symbol: it.symbol,
      }))
    : DEMO_ASSET_SEEDS.filter(
        (s) =>
          trimmed.length > 0 &&
          (s.asset.name.includes(trimmed) ||
            s.asset.symbol.includes(trimmed) ||
            s.asset.pinyin.toLowerCase().includes(trimmed.toLowerCase())),
      )
        .slice(0, 6)
        .map((s) => ({
          assetId: s.asset.asset_id,
          name: s.asset.name,
          symbol: s.asset.symbol,
        }));

  const pickColor = () => {
    const used = new Set(targets.map((t) => t.color));
    return COMPARE_COLORS.find((c) => !used.has(c)) ?? COMPARE_COLORS[0];
  };

  const handleAdd = (item: { assetId: string; name: string; symbol: string }) => {
    if (
      item.assetId === currentAssetId ||
      targets.length >= 2 ||
      targets.some((t) => t.assetId === item.assetId)
    ) {
      return;
    }
    onAddTarget({ ...item, color: pickColor() });
    setKeyword("");
  };

  return (
    <div className="mb-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/45 p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-[var(--text-secondary)]">对比叠加（归一化收益）:</span>
          {targets.map((t) => (
            <span
              key={t.assetId}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px]"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color }} />
              <span>{t.name}</span>
              <button
                type="button"
                onClick={() => onRemoveTarget(t.assetId)}
                className="text-[var(--text-muted)] hover:text-rose-500"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          {targets.length < 2
            ? PRESET_BENCHMARKS.filter(
                (p) =>
                  p.assetId !== currentAssetId && !targets.some((t) => t.assetId === p.assetId),
              ).map((p) => (
                <button
                  key={p.assetId}
                  type="button"
                  onClick={() => handleAdd(p)}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--hairline)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                >
                  <Plus className="h-2.5 w-2.5" />
                  <span>{p.name}</span>
                </button>
              ))
            : null}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
          title="收起对比面板"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {targets.length < 2 ? (
        <div className="relative mt-2 max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索代码/简称叠加对比（最多 2 只）..."
            className="w-full rounded-lg border border-[var(--hairline)] bg-[var(--surface)] py-1 pr-2.5 pl-8 text-xs outline-none focus:border-[var(--accent)]"
          />
          {trimmed.length > 0 && searchCandidates.length > 0 ? (
            <div className="absolute right-0 left-0 z-40 mt-1 max-h-40 overflow-y-auto rounded-lg border border-[var(--hairline)] bg-[var(--surface-elevated)] p-1 shadow-lg">
              {searchCandidates.map((cand) => (
                <button
                  key={cand.assetId}
                  type="button"
                  onClick={() => handleAdd(cand)}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--surface-muted)]"
                >
                  <span className="font-medium text-[var(--text-primary)]">{cand.name}</span>
                  <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                    {cand.symbol}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
