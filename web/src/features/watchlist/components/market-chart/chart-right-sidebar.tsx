"use client";

import { useEffect, useState } from "react";

import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import type { RealtimeSnapshot } from "../../mock-data";
import { ChartIndicatorLegend, type TechnicalLineLegendItem } from "./chart-indicator-legend";
import type { CyqResult } from "./cyq-calculator";
import { CyqPanel } from "./cyq-panel";
import { OrderBookPanel } from "./order-book-panel";

type SidebarTab = "legend" | "orderbook" | "cyq";

interface ChartRightSidebarProps {
  isIntraday: boolean;
  isIndex: boolean;
  isStock: boolean;
  isDailyKline: boolean;
  chartTheme: ChartThemeConfig;
  items: TechnicalLineLegendItem[];
  decimals: number;
  canAddLevel?: boolean;
  onQuickAddLevel?: () => void;
  realtimeSnapshot?: RealtimeSnapshot | null;
  prevClose: number;
  cyq: CyqResult | null;
  showCyqOverlay: boolean;
  onToggleCyqOverlay: () => void;
  onSwitchToDailyKline: () => void;
}

/**
 * 主图右侧多 Tab 边栏（「图例 / 盘口 / 筹码」），分时自动聚焦盘口，K 线自动聚焦图例，支持随时切换。
 */
export function ChartRightSidebar({
  isIntraday,
  isIndex,
  isStock,
  isDailyKline,
  chartTheme,
  items,
  decimals,
  canAddLevel = false,
  onQuickAddLevel,
  realtimeSnapshot,
  prevClose,
  cyq,
  showCyqOverlay,
  onToggleCyqOverlay,
  onSwitchToDailyKline,
}: ChartRightSidebarProps) {
  const [activeTab, setActiveTab] = useState<SidebarTab>(
    isIntraday && !isIndex ? "orderbook" : "legend",
  );

  useEffect(() => {
    setActiveTab((prev) => {
      if (isIndex) return "legend";
      if (isStock && prev === "cyq") return "cyq";
      return isIntraday ? "orderbook" : "legend";
    });
  }, [isIndex, isIntraday, isStock]);

  const hasLegendContent = items.length > 0 || canAddLevel;
  if (isIndex && !hasLegendContent) return null;

  const effectiveTab: SidebarTab = isIndex
    ? "legend"
    : !isStock && activeTab === "cyq"
      ? "legend"
      : activeTab;

  return (
    <aside
      aria-label="图表右侧面板"
      className="flex w-full shrink-0 flex-col gap-2 pt-1 lg:max-h-[450px] lg:w-[164px] lg:overflow-y-auto lg:border-l lg:border-[var(--hairline)] lg:pl-2.5"
    >
      {!isIndex ? (
        <div
          className={cn(
            "grid rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)] p-0.5 text-[11px]",
            isStock ? "grid-cols-3" : "grid-cols-2",
          )}
        >
          <button
            type="button"
            onClick={() => setActiveTab("legend")}
            className={cn(
              "rounded-md px-1 py-1 font-medium transition-colors",
              effectiveTab === "legend"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            {isStock ? "图例" : "技术图例"}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("orderbook")}
            className={cn(
              "rounded-md px-1 py-1 font-medium transition-colors",
              effectiveTab === "orderbook"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            {isStock ? "盘口" : "五档盘口"}
          </button>
          {isStock ? (
            <button
              type="button"
              onClick={() => setActiveTab("cyq")}
              className={cn(
                "rounded-md px-1 py-1 font-medium transition-colors",
                effectiveTab === "cyq"
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              筹码
            </button>
          ) : null}
        </div>
      ) : null}

      {effectiveTab === "cyq" && isStock ? (
        <CyqPanel
          chartTheme={chartTheme}
          cyq={cyq}
          isDailyKline={isDailyKline}
          decimals={decimals}
          showOverlay={showCyqOverlay}
          onToggleOverlay={onToggleCyqOverlay}
          onSwitchToDailyKline={onSwitchToDailyKline}
        />
      ) : effectiveTab === "orderbook" ? (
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
