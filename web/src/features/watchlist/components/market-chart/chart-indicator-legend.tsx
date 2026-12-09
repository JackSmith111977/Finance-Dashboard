"use client";

import { cn } from "@/lib/utils";

export interface TechnicalLineLegendItem {
  id: string;
  label: string;
  color: string;
  lineStyle?: "solid" | "dashed";
  group?: "indicator" | "target";
  visible: boolean;
  value: number | null;
  onToggle: () => void;
}

interface ChartIndicatorLegendProps {
  items: TechnicalLineLegendItem[];
  decimals: number;
}

function LegendItemButton({ item, decimals }: { item: TechnicalLineLegendItem; decimals: number }) {
  return (
    <button
      type="button"
      aria-pressed={item.visible}
      onClick={item.onToggle}
      title={item.visible ? `点击隐藏 ${item.label}` : `点击显示 ${item.label}`}
      className={cn(
        "flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left transition-all",
        item.visible
          ? "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-primary)] shadow-[var(--shadow-s)] hover:border-[var(--border)]"
          : "border-transparent bg-[var(--surface-muted)]/40 text-[var(--text-muted)] opacity-55 hover:opacity-80",
      )}
    >
      <span className="flex w-full items-center gap-1.5 text-[11px] leading-tight">
        <svg width="18" height="10" viewBox="0 0 18 10" className="shrink-0" aria-hidden="true">
          <line
            x1="1"
            y1="5"
            x2="17"
            y2="5"
            stroke={item.visible ? item.color : "currentColor"}
            strokeWidth={item.visible ? 2 : 1.5}
            strokeLinecap="round"
            strokeDasharray={
              item.visible ? (item.lineStyle === "dashed" ? "4 2" : undefined) : "3 2"
            }
          />
        </svg>
        <span className={cn("font-medium whitespace-nowrap", !item.visible && "line-through")}>
          {item.label}
        </span>
      </span>

      <span className="num-tabular pl-[24px] text-[10px] leading-tight text-[var(--text-secondary)]">
        {item.visible && item.value !== null ? item.value.toFixed(decimals) : "--"}
      </span>
    </button>
  );
}

/**
 * K 线右侧纵向「颜色 + 线条」图例栏（双行排版防重叠，分区承载技术线与目标参考线）。
 */
export function ChartIndicatorLegend({ items, decimals }: ChartIndicatorLegendProps) {
  if (items.length === 0) return null;

  const indicatorItems = items.filter((item) => (item.group ?? "indicator") === "indicator");
  const targetItems = items.filter((item) => item.group === "target");

  return (
    <aside
      aria-label="图表线条图例"
      className="flex shrink-0 flex-wrap items-center gap-1.5 pt-1 lg:max-h-[340px] lg:w-[136px] lg:flex-col lg:flex-nowrap lg:items-stretch lg:overflow-y-auto lg:border-l lg:border-[var(--hairline)] lg:pl-2.5"
    >
      {indicatorItems.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 lg:flex-col lg:items-stretch">
          <div className="hidden px-1 pb-0.5 text-[10px] font-medium tracking-wider text-[var(--text-muted)] lg:block">
            技术线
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
    </aside>
  );
}
