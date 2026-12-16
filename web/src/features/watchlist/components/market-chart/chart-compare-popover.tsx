"use client";

import { Plus, Search, X } from "lucide-react";
import { useState } from "react";

import { useAssetPeersQuery, useAssetSearchQuery, useBackendAvailability } from "../../api/hooks";
import { DEMO_ASSET_SEEDS } from "../../mock-data";

export interface CompareTargetSpec {
  assetId: string;
  kind: "asset" | "board";
  boardName?: string;
  name: string;
  symbol: string;
  color: string;
}

const COMPARE_COLORS = ["#ec4899", "#10b981"];

type CandidateItem = Omit<CompareTargetSpec, "color">;

const PRESET_BENCHMARKS: CandidateItem[] = [
  { assetId: "000001.SSE", kind: "asset", name: "上证指数", symbol: "000001" },
  { assetId: "000300.SSE", kind: "asset", name: "沪深300", symbol: "000300" },
  { assetId: "399006.SZSE", kind: "asset", name: "创业板指", symbol: "399006" },
  { assetId: "000688.SSE", kind: "asset", name: "科创50", symbol: "000688" },
];

const PRESET_HEDGE_ETFS: CandidateItem[] = [
  { assetId: "510880.SSE", kind: "asset", name: "红利ETF", symbol: "510880" },
  { assetId: "518880.SSE", kind: "asset", name: "黄金ETF", symbol: "518880" },
  { assetId: "511090.SSE", kind: "asset", name: "30年国债ETF", symbol: "511090" },
  { assetId: "512800.SSE", kind: "asset", name: "银行ETF", symbol: "512800" },
];

interface ChartComparePopoverProps {
  currentAssetId: string;
  currentIndustry?: string | null;
  isIntraday: boolean;
  targets: CompareTargetSpec[];
  onAddTarget: (spec: CompareTargetSpec) => void;
  onRemoveTarget: (assetId: string) => void;
  onClose: () => void;
}

/**
 * 标的对比叠加选择器（宽基锚点 / 所属行业与同行 / 风格与避险对冲 + 全市场搜索，最多叠加 2 项）。
 */
export function ChartComparePopover({
  currentAssetId,
  currentIndustry,
  isIntraday,
  targets,
  onAddTarget,
  onRemoveTarget,
  onClose,
}: ChartComparePopoverProps) {
  const [keyword, setKeyword] = useState("");
  const { isLiveApi } = useBackendAvailability();
  const trimmed = keyword.trim();

  const searchQuery = useAssetSearchQuery(trimmed, "ALL", isLiveApi && trimmed.length >= 1);
  const peersQuery = useAssetPeersQuery(currentAssetId, isLiveApi, 6);

  const searchCandidates: CandidateItem[] = isLiveApi
    ? (searchQuery.data?.items ?? []).slice(0, 8).map((it) => ({
        assetId: it.asset_id,
        kind: "asset",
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
          kind: "asset",
          name: s.asset.name,
          symbol: s.asset.symbol,
        }));

  const peerItems: CandidateItem[] = isLiveApi
    ? (peersQuery.data?.items ?? []).slice(0, 4).map((it) => ({
        assetId: it.asset_id,
        kind: "asset",
        name: it.name,
        symbol: it.symbol,
      }))
    : DEMO_ASSET_SEEDS.filter(
        (s) =>
          Boolean(currentIndustry) &&
          s.asset.industry_name === currentIndustry &&
          s.asset.asset_id !== currentAssetId,
      )
        .slice(0, 4)
        .map((s) => ({
          assetId: s.asset.asset_id,
          kind: "asset",
          name: s.asset.name,
          symbol: s.asset.symbol,
        }));

  const industryPeersGroup: CandidateItem[] = [
    ...(currentIndustry
      ? [
          {
            assetId: `BOARD:${currentIndustry}`,
            kind: "board" as const,
            boardName: currentIndustry,
            name: `${currentIndustry}板块`,
            symbol: "行业",
          },
        ]
      : []),
    ...peerItems,
  ];

  const pickColor = () => {
    const used = new Set(targets.map((t) => t.color));
    return COMPARE_COLORS.find((c) => !used.has(c)) ?? COMPARE_COLORS[0];
  };

  const handleAdd = (item: CandidateItem) => {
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

  const renderPresetGroup = (title: string, items: CandidateItem[]) => {
    const visible = items.filter(
      (p) => p.assetId !== currentAssetId && !targets.some((t) => t.assetId === p.assetId),
    );
    if (visible.length === 0) return null;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-[var(--text-muted)]">{title}:</span>
        {visible.map((p) => (
          <button
            key={p.assetId}
            type="button"
            onClick={() => handleAdd(p)}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--hairline)] bg-[var(--surface)]/65 px-2 py-0.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-2.5 w-2.5" />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="mb-2.5 space-y-2 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/45 p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-[var(--text-secondary)]">
            {isIntraday ? "分时同%轴叠加对比" : "归一化收益叠加对比"}:
          </span>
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
          {targets.length === 0 ? (
            <span className="text-[11px] text-[var(--text-muted)]">最多叠加 2 个对比标的/板块</span>
          ) : null}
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
        <div className="space-y-1.5">
          {renderPresetGroup("宽基锚点", PRESET_BENCHMARKS)}
          {renderPresetGroup("所属行业与同行", industryPeersGroup)}
          {renderPresetGroup("风格与避险对冲", PRESET_HEDGE_ETFS)}

          <div className="relative max-w-xs pt-0.5">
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
        </div>
      ) : null}
    </div>
  );
}
