"use client";

import { Plus, X } from "lucide-react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { cn } from "@/lib/utils";

export interface TechnicalLineLegendItem {
  id: string;
  label: string;
  color: string;
  lineStyle?: "solid" | "dashed";
  group?: "indicator" | "target" | "level";
  visible: boolean;
  value: number | null;
  onToggle: () => void;
  onRemove?: () => void;
}

interface ChartIndicatorLegendProps {
  items: TechnicalLineLegendItem[];
  decimals: number;
  canAddLevel?: boolean;
  onQuickAddLevel?: () => void;
  embedded?: boolean;
}

function LegendItemButton({ item, decimals }: { item: TechnicalLineLegendItem; decimals: number }) {
  return (
    <div
      className={cn(
        "group relative flex items-center rounded-lg border transition-all",
        item.visible
          ? "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-primary)] shadow-[var(--shadow-s)] hover:border-[var(--border)]"
          : "border-transparent bg-[var(--surface-muted)]/40 text-[var(--text-muted)] opacity-55 hover:opacity-80",
      )}
    >
      <button
        type="button"
        aria-pressed={item.visible}
        onClick={item.onToggle}
        title={item.visible ? `点击隐藏 ${item.label}` : `点击显示 ${item.label}`}
        className="flex flex-1 flex-col items-start gap-0.5 px-2.5 py-1.5 text-left"
      >
        <span className="flex w-full items-center gap-1.5 text-[11px] leading-tight">
          <svg width="16" height="10" viewBox="0 0 16 10" className="shrink-0" aria-hidden="true">
            <line
              x1="1"
              y1="5"
              x2="15"
              y2="5"
              stroke={item.visible ? item.color : "currentColor"}
              strokeWidth={item.visible ? 2 : 1.5}
              strokeLinecap="round"
              strokeDasharray={
                item.visible ? (item.lineStyle === "dashed" ? "4 2" : undefined) : "3 2"
              }
            />
          </svg>
          <span
            className={cn(
              "truncate font-medium whitespace-nowrap",
              !item.visible && "line-through",
            )}
          >
            {item.label}
          </span>
        </span>

        <span className="num-tabular pl-[22px] text-[10px] leading-tight text-[var(--text-secondary)]">
          {item.visible && item.value !== null ? item.value.toFixed(decimals) : "--"}
        </span>
      </button>

      {item.id === "boll" ? <GlossaryTip termKey="boll" size="xs" className="mr-1.5 ml-0" /> : null}

      {item.onRemove ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            item.onRemove?.();
          }}
          title={`删除 ${item.label}`}
          className="mr-1 rounded p-0.5 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-500"
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * K 线右侧纵向「颜色 + 线条」图例栏（分区承载技术线、目标价线与自定义水平参考线）。
 */
export function ChartIndicatorLegend({
  items,
  decimals,
  canAddLevel = false,
  onQuickAddLevel,
  embedded = false,
}: ChartIndicatorLegendProps) {
  if (items.length === 0 && !canAddLevel) return null;

  const indicatorItems = items.filter((item) => (item.group ?? "indicator") === "indicator");
  const targetItems = items.filter((item) => item.group === "target");
  const levelItems = items.filter((item) => item.group === "level");

  const content = (
    <>
      {indicatorItems.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 lg:flex-col lg:items-stretch">
          <div className="hidden items-center px-1 pb-0.5 text-[10px] font-medium tracking-wider text-[var(--text-muted)] lg:flex">
            <span>技术线</span>
            <GlossaryTip termKey="ma_lines" size="xs" />
          </div>
          {indicatorItems.map((item) => (
            <LegendItemButton key={item.id} item={item} decimals={decimals} />
          ))}
        </div>
      ) : null}

      {targetItems.length > 0 ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-1.5 lg:flex-col lg:items-stretch",
            indicatorItems.length > 0 &&
              "lg:mt-1.5 lg:border-t lg:border-[var(--hairline)] lg:pt-2",
          )}
        >
          <div className="hidden px-1 pb-0.5 text-[10px] font-medium tracking-wider text-[var(--text-muted)] lg:block">
            目标价线
          </div>
          {targetItems.map((item) => (
            <LegendItemButton key={item.id} item={item} decimals={decimals} />
          ))}
        </div>
      ) : null}

      {levelItems.length > 0 || canAddLevel ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-1.5 lg:flex-col lg:items-stretch",
            (indicatorItems.length > 0 || targetItems.length > 0) &&
              "lg:mt-1.5 lg:border-t lg:border-[var(--hairline)] lg:pt-2",
          )}
        >
          <div className="flex items-center justify-between px-1 pb-0.5">
            <span className="text-[10px] font-medium tracking-wider text-[var(--text-muted)]">
              参考线
            </span>
            {canAddLevel && onQuickAddLevel ? (
              <button
                type="button"
                onClick={onQuickAddLevel}
                title="添加水平支撑/压力参考线"
                className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3 w-3" />
                <span>添加</span>
              </button>
            ) : null}
          </div>
          {levelItems.map((item) => (
            <LegendItemButton key={item.id} item={item} decimals={decimals} />
          ))}
        </div>
      ) : null}
    </>
  );

  if (embedded) {
    return (
      <div className="flex flex-wrap items-center gap-1.5 lg:flex-col lg:flex-nowrap lg:items-stretch">
        {content}
      </div>
    );
  }

  return (
    <aside
      aria-label="图表线条图例"
      className="flex shrink-0 flex-wrap items-center gap-1.5 pt-1 lg:max-h-[420px] lg:w-[140px] lg:flex-col lg:flex-nowrap lg:items-stretch lg:overflow-y-auto lg:border-l lg:border-[var(--hairline)] lg:pl-2.5"
    >
      {content}
    </aside>
  );
}
