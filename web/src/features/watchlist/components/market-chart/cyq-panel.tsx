"use client";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import type { CyqResult } from "./cyq-calculator";

interface CyqPanelProps {
  chartTheme: ChartThemeConfig;
  cyq: CyqResult | null;
  isDailyKline: boolean;
  decimals: number;
  showOverlay: boolean;
  onToggleOverlay: () => void;
  onSwitchToDailyKline: () => void;
}

/**
 * 主图右侧「筹码」Tab 面板：渲染任意日 K 截面筹码峰、获利比例、平均成本与 70%/90% 成本集中度。
 */
export function CyqPanel({
  chartTheme,
  cyq,
  isDailyKline,
  decimals,
  showOverlay,
  onToggleOverlay,
  onSwitchToDailyKline,
}: CyqPanelProps) {
  if (!isDailyKline) {
    return (
      <div className="space-y-2.5 rounded-lg border border-dashed border-[var(--hairline)] px-2.5 py-4 text-center text-[11px] text-[var(--text-muted)]">
        <p className="leading-relaxed">筹码分布（CYQ）仅适用于个股日 K 线周期。</p>
        <button
          type="button"
          onClick={onSwitchToDailyKline}
          className="rounded-md border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border)]"
        >
          切换至日 K 查看
        </button>
      </div>
    );
  }

  if (!cyq) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--hairline)] px-2.5 py-5 text-center text-[11px] text-[var(--text-muted)]">
        暂无足够日 K 数据估算筹码分布
      </div>
    );
  }

  const svgW = 148;
  const svgH = 152;
  const padY = 8;
  const plotH = svgH - padY * 2;
  const maxBarW = 94;
  const span = Math.max(cyq.maxPrice - cyq.minPrice, 1e-6);
  const priceToLocalY = (p: number) =>
    padY + Math.max(0, Math.min(1, 1 - (p - cyq.minPrice) / span)) * plotH;
  const barH = Math.max(1.1, plotH / cyq.bins.length);
  const currentY = priceToLocalY(cyq.currentPrice);
  const avgY = priceToLocalY(cyq.avgCost);
  const profitPct = cyq.profitRatio * 100;

  return (
    <div className="space-y-2 text-[11px]">
      <div className="flex items-center justify-between gap-1 px-0.5">
        <span className="num-tabular font-mono-code inline-flex items-center text-[10px] text-[var(--text-muted)]">
          {cyq.tradeDate}
          <GlossaryTip termKey="cyq" size="xs" />
        </span>
        <button
          type="button"
          onClick={onToggleOverlay}
          title="在 K 线主图右侧半透明叠加显示当日筹码峰"
          className={cn(
            "rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors",
            showOverlay
              ? "border-[var(--accent)]/50 bg-[var(--accent)]/12 text-[var(--accent)]"
              : "border-[var(--hairline)] bg-[var(--surface-muted)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
          )}
        >
          {showOverlay ? "已叠加主图" : "叠加主图"}
        </button>
      </div>

      <div className="rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)]/30 p-1.5">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-auto w-full">
          {cyq.bins.map((bin, idx) => {
            const w = (bin.ratio / cyq.maxBinRatio) * maxBarW;
            if (w < 0.4) return null;
            const y = priceToLocalY(bin.price) - barH / 2;
            return (
              <rect
                key={idx}
                x={4}
                y={y}
                width={w}
                height={barH}
                fill={bin.isProfit ? chartTheme.upColor : chartTheme.downColor}
                fillOpacity={bin.isProfit ? "0.78" : "0.58"}
                rx={0.4}
              />
            );
          })}

          <line
            x1={2}
            y1={avgY}
            x2={svgW - 40}
            y2={avgY}
            stroke="#f59e0b"
            strokeWidth="1"
            strokeDasharray="2.5 2"
          />
          <line
            x1={2}
            y1={currentY}
            x2={svgW - 40}
            y2={currentY}
            stroke={chartTheme.textPrimary}
            strokeWidth="1"
            strokeDasharray="3 2"
            opacity="0.85"
          />

          <text
            x={svgW - 3}
            y={padY + 6}
            textAnchor="end"
            fill={chartTheme.textMuted}
            fontSize="8.5"
            fontFamily={chartTheme.monoFontFamily}
          >
            {cyq.maxPrice.toFixed(decimals)}
          </text>
          <text
            x={svgW - 3}
            y={Math.min(svgH - 14, Math.max(padY + 16, avgY + 3))}
            textAnchor="end"
            fill="#f59e0b"
            fontSize="8.5"
            fontFamily={chartTheme.monoFontFamily}
          >
            {cyq.avgCost.toFixed(decimals)}
          </text>
          <text
            x={svgW - 3}
            y={svgH - padY}
            textAnchor="end"
            fill={chartTheme.textMuted}
            fontSize="8.5"
            fontFamily={chartTheme.monoFontFamily}
          >
            {cyq.minPrice.toFixed(decimals)}
          </text>
        </svg>
      </div>

      <div className="space-y-1.5 px-0.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center text-[var(--text-muted)]">
            获利比例
            <GlossaryTip termKey="cyq_profit_ratio" size="xs" />
          </span>
          <span
            className="num-tabular font-semibold"
            style={{ color: profitPct >= 50 ? chartTheme.upColor : chartTheme.downColor }}
          >
            {profitPct.toFixed(1)}%
          </span>
        </div>
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
          <div
            style={{
              width: `${Math.max(0, Math.min(100, profitPct))}%`,
              backgroundColor: chartTheme.upColor,
            }}
          />
          <div
            style={{
              width: `${Math.max(0, Math.min(100, 100 - profitPct))}%`,
              backgroundColor: chartTheme.downColor,
              opacity: 0.65,
            }}
          />
        </div>

        <div className="num-tabular flex items-center justify-between pt-0.5">
          <span className="inline-flex items-center text-[var(--text-muted)]">
            平均成本
            <GlossaryTip termKey="cyq_avg_cost" size="xs" />
          </span>
          <span className="font-medium text-amber-600 dark:text-amber-400">
            {cyq.avgCost.toFixed(decimals)}
          </span>
        </div>
        <div className="num-tabular flex items-center justify-between">
          <span className="text-[var(--text-muted)]">主筹码峰</span>
          <span className="font-medium text-[var(--text-primary)]">
            {cyq.peakPrice.toFixed(decimals)}
          </span>
        </div>

        <div className="space-y-1 border-t border-[var(--hairline)] pt-1.5 text-[10px]">
          <div className="num-tabular flex items-center justify-between">
            <span className="text-[var(--text-muted)]">90% 成本</span>
            <span className="text-[var(--text-secondary)]">
              {cyq.cost90Low.toFixed(decimals)}-{cyq.cost90High.toFixed(decimals)}
            </span>
          </div>
          <div className="num-tabular flex items-center justify-between">
            <span className="inline-flex items-center text-[var(--text-muted)]">
              90% 集中度
              <GlossaryTip termKey="cyq_concentration" size="xs" />
            </span>
            <span className="font-medium text-[var(--text-primary)]">
              {(cyq.concentration90 * 100).toFixed(1)}%
            </span>
          </div>
          <div className="num-tabular flex items-center justify-between">
            <span className="text-[var(--text-muted)]">70% 成本</span>
            <span className="text-[var(--text-secondary)]">
              {cyq.cost70Low.toFixed(decimals)}-{cyq.cost70High.toFixed(decimals)}
            </span>
          </div>
          <div className="num-tabular flex items-center justify-between">
            <span className="text-[var(--text-muted)]">70% 集中度</span>
            <span className="font-medium text-[var(--text-primary)]">
              {(cyq.concentration70 * 100).toFixed(1)}%
            </span>
          </div>
        </div>
      </div>

      <p className="border-t border-[var(--hairline)] pt-1 text-[9.5px] leading-snug text-[var(--text-muted)]">
        *近 {cyq.sampleDays} 日换手率衰减估算
        {!cyq.hasRealTurnover ? "（部分缺换手率，按均值估算）" : ""}
      </p>
    </div>
  );
}
