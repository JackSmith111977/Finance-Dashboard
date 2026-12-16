"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

import type { RealtimeSnapshot } from "../../mock-data";
import { ChartIndicatorLegend, type TechnicalLineLegendItem } from "./chart-indicator-legend";
import { OrderBookPanel } from "./order-book-panel";

type SidebarTab = "legend" | "orderbook";

interface ChartRightSidebarProps {
  isIntraday: boolean;
  isIndex: boolean;
  items: TechnicalLineLegendItem[];
  decimals: number;
  canAddLevel?: boolean;
  onQuickAddLevel?: () => void;
  realtimeSnapshot?: RealtimeSnapshot | null;
  prevClose: number;
}

/**
 * 主图右侧双 Tab 边栏（「技术图例 / 五档盘口」），分时模式自动聚焦盘口，K 线自动聚焦图例，支持随时切换。
 */
export function ChartRightSidebar({
  isIntraday,
  isIndex,
  items,
  decimals,
  canAddLevel = false,
  onQuickAddLevel,
  realtimeSnapshot,
  prevClose,
}: ChartRightSidebarProps) {
  const [activeTab, setActiveTab] = useState<SidebarTab>(
    isIntraday && !isIndex ? "orderbook" : "legend",
  );

  useEffect(() => {
    setActiveTab(isIntraday && !isIndex ? "orderbook" : "legend");
  }, [isIntraday, isIndex]);

  const hasLegendContent = items.length > 0 || canAddLevel;
  if (isIndex && !hasLegendContent) return null;

  const effectiveTab: SidebarTab = isIndex ? "legend" : activeTab;

  return (
    <aside
      aria-label="图表右侧面板"
      className="flex w-full shrink-0 flex-col gap-2 pt-1 lg:max-h-[420px] lg:w-[164px] lg:overflow-y-auto lg:border-l lg:border-[var(--hairline)] lg:pl-2.5"
    >
      {!isIndex ? (
        <div className="grid grid-cols-2 rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setActiveTab("legend")}
            className={cn(
              "rounded-md px-1.5 py-1 font-medium transition-colors",
              effectiveTab === "legend"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            技术图例
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("orderbook")}
            className={cn(
              "rounded-md px-1.5 py-1 font-medium transition-colors",
              effectiveTab === "orderbook"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            五档盘口
          </button>
        </div>
      ) : null}

      {effectiveTab === "orderbook" ? (
        <OrderBookPanel snapshot={realtimeSnapshot} prevClose={prevClose} decimals={decimals} />
      ) : hasLegendContent ? (
        <ChartIndicatorLegend
          embedded
          items={items}
          decimals={decimals}
          canAddLevel={canAddLevel}
          onQuickAddLevel={onQuickAddLevel}
        />
      ) : (
        <div className="rounded-lg border border-dashed border-[var(--hairline)] px-2.5 py-4 text-center text-[11px] text-[var(--text-muted)]">
          当前分时模式暂无技术线，可在右侧查看五档盘口
        </div>
      )}
    </aside>
  );
}
