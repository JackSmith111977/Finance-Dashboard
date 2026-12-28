"use client";

import { X } from "lucide-react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { InlineSpinner } from "@/components/ui/loading-feedback";
import { cn } from "@/lib/utils";

import { formatSignedPct, getDeltaTextClass } from "../../format";
import type { CompareOverlayItem } from "./types";

interface ChartCompareHudProps {
  mainName: string;
  mainComparePct: Array<number | null> | null;
  compareOverlays: CompareOverlayItem[];
  activeIdx: number;
  onRemoveTarget: (assetId: string) => void;
}

function getValueAtOrLatest(values: Array<number | null> | null, idx: number): number | null {
  if (!values || values.length === 0) return null;
  const clamped = Math.max(0, Math.min(values.length - 1, idx));
  const atIdx = values[clamped];
  if (atIdx !== null && Number.isFinite(atIdx)) return atIdx;
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) return v;
  }
  return null;
}

/**
 * 跨品种对比 HUD：实时展示主标与对比标的同分钟/同交易日涨跌幅、超额强弱差 Alpha 与窗口相关系数 r。
 */
export function ChartCompareHud({
  mainName,
  mainComparePct,
  compareOverlays,
  activeIdx,
  onRemoveTarget,
}: ChartCompareHudProps) {
  if (compareOverlays.length === 0 || !mainComparePct) return null;

  const mainVal = getValueAtOrLatest(mainComparePct, activeIdx);

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)]/35 px-2.5 py-1.5 text-[11px]">
      <div className="num-tabular inline-flex items-center gap-1.5 pr-1">
        <span className="h-2 w-2 rounded-full bg-[#2563eb]" />
        <span className="font-medium text-[var(--text-primary)]">{mainName}</span>
        <span className={cn("font-semibold", getDeltaTextClass(mainVal))}>
          {mainVal !== null ? formatSignedPct(mainVal, true, 2) : "--"}
        </span>
      </div>

      {compareOverlays.map((item) => {
        const compVal = getValueAtOrLatest(item.pctValues, activeIdx);
        const alpha = mainVal !== null && compVal !== null ? mainVal - compVal : null;
        const corr = item.correlation;
        const corrHint =
          corr === null ? null : corr >= 0.6 ? "强共振" : corr <= -0.35 ? "负相关/对冲" : null;

        return (
          <div
            key={item.assetId}
            className="num-tabular inline-flex items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-0.5"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: item.color }}
            />
            <span className="font-medium text-[var(--text-primary)]">{item.name}</span>

            {item.isLoading && compVal === null ? (
              <InlineSpinner className="h-3 w-3" label={`加载 ${item.name}`} />
            ) : (
              <>
                <span className={cn("font-semibold", getDeltaTextClass(compVal))}>
                  {compVal !== null ? formatSignedPct(compVal, true, 2) : "--"}
                </span>
                {alpha !== null ? (
                  <span className="inline-flex items-center text-[var(--text-muted)]">
                    Alpha&nbsp;
                    <strong className={getDeltaTextClass(alpha)}>
                      {formatSignedPct(alpha, true, 2)}
                    </strong>
                    <GlossaryTip termKey="alpha_spread" size="xs" />
                  </span>
                ) : null}
                {corr !== null ? (
                  <span
                    className="inline-flex items-center text-[var(--text-muted)]"
                    title="当前窗口收益序列皮尔逊相关系数"
                  >
                    r={corr.toFixed(2)}
                    {corrHint ? (
                      <span className="py-0.2 ml-1 rounded bg-[var(--surface-muted)] px-1 text-[9px] text-[var(--text-secondary)]">
                        {corrHint}
                      </span>
                    ) : null}
                    <GlossaryTip termKey="pearson_corr" size="xs" />
                  </span>
                ) : null}
              </>
            )}

            <button
              type="button"
              onClick={() => onRemoveTarget(item.assetId)}
              title={`移除 ${item.name}`}
              className="text-[var(--text-muted)] hover:text-rose-500"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
