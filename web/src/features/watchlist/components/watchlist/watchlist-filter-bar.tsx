"use client";

import { BellRing, Plus, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";

import { getAssetTypeLabel } from "../../format";
import {
  DEMO_METRIC_CATALOG,
  type AssetTag,
  type AssetType,
  type CompareOp,
} from "../../mock-data";
import { AssetTagPill } from "../asset-tag-strip";

export type TypeFilter = "ALL" | AssetType;

export interface ScreenerCondition {
  id: string;
  metric: string;
  op: CompareOp;
  value: string;
}

interface WatchlistFilterBarProps {
  onlyAlerts: boolean;
  typeFilter: TypeFilter;
  selectedTags: string[];
  allAvailableTags: AssetTag[];
  conditions: ScreenerCondition[];
  onToggleOnlyAlerts: () => void;
  onChangeTypeFilter: (next: TypeFilter) => void;
  onToggleTag: (label: string) => void;
  onAddCondition: () => void;
  onUpdateCondition: (idx: number, patch: Partial<ScreenerCondition>) => void;
  onRemoveCondition: (idx: number) => void;
  onClearAll: () => void;
}

/**
 * 自选表可折叠条件选股与彩色标签筛选栏。
 */
export function WatchlistFilterBar({
  onlyAlerts,
  typeFilter,
  selectedTags,
  allAvailableTags,
  conditions,
  onToggleOnlyAlerts,
  onChangeTypeFilter,
  onToggleTag,
  onAddCondition,
  onUpdateCondition,
  onRemoveCondition,
  onClearAll,
}: WatchlistFilterBarProps) {
  return (
    <div className="space-y-3 border-b border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleOnlyAlerts}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium",
              onlyAlerts
                ? "border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)]",
            )}
          >
            <BellRing className="h-3 w-3" />
            仅看命中提醒
          </button>

          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface)] p-0.5">
            {(["ALL", "STOCK", "ETF", "INDEX"] as TypeFilter[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => onChangeTypeFilter(t)}
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                  typeFilter === t
                    ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                    : "text-[var(--text-secondary)]",
                )}
              >
                {t === "ALL" ? "全类型" : getAssetTypeLabel(t)}
              </button>
            ))}
          </div>

          {allAvailableTags.map((tag) => (
            <AssetTagPill
              key={tag.label}
              tag={tag}
              size="sm"
              active={selectedTags.includes(tag.label)}
              onClick={() => onToggleTag(tag.label)}
            />
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onAddCondition}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 font-medium hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3 w-3" />
            添加指标条件
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            清空筛选
          </button>
        </div>
      </div>

      {conditions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {conditions.map((cond, idx) => (
            <div
              key={cond.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1"
            >
              <select
                value={cond.metric}
                onChange={(e) => onUpdateCondition(idx, { metric: e.target.value })}
                className="bg-transparent text-xs outline-none"
              >
                {DEMO_METRIC_CATALOG.filter((m) => m.alertable).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <select
                value={cond.op}
                onChange={(e) => onUpdateCondition(idx, { op: e.target.value as CompareOp })}
                className="bg-transparent text-xs outline-none"
              >
                <option value="<=">&le;</option>
                <option value=">=">&ge;</option>
                <option value="<">&lt;</option>
                <option value=">">&gt;</option>
              </select>
              <input
                type="text"
                value={cond.value}
                onChange={(e) => onUpdateCondition(idx, { value: e.target.value })}
                className="num-tabular font-mono-code w-16 rounded border border-[var(--hairline)] px-1.5 py-0.5 text-xs outline-none"
              />
              <button
                type="button"
                onClick={() => onRemoveCondition(idx)}
                className="text-[var(--text-muted)] hover:text-rose-500"
                aria-label="删除条件"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
