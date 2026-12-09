"use client";

import { cn } from "@/lib/utils";

import { formatCompactAmount, formatSignedPct, getDeltaTextClass } from "../../format";
import type { KlineBar } from "../../mock-data";
import type { CandleTradeGroup } from "./trade-markers";
import type { KlineCursorInspection } from "./types";

interface KlineCursorTooltipProps {
  bar: KlineBar;
  inspection: KlineCursorInspection;
  decimals: number;
  position: { left: number; top: number };
  candleTrades?: CandleTradeGroup;
}

/**
 * K 线单柱上下界随动数值定位浮卡（固定位于鼠标右侧且自动避让买卖记录卡片）。
 */
export function KlineCursorTooltip({
  bar,
  inspection,
  decimals,
  position,
  candleTrades,
}: KlineCursorTooltipProps) {
  const barTrades = candleTrades ? [...candleTrades.buys, ...candleTrades.sells] : [];
  return (
    <div
      style={{
        left: position.left,
        top: position.top,
        boxShadow: "var(--shadow-floating)",
      }}
      className="pointer-events-none absolute z-20 hidden w-[236px] rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)]/94 p-3 text-[11px] backdrop-blur-md sm:block"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] pb-1.5">
        <span className="font-mono-code font-semibold text-[var(--text-primary)]">
          {bar.trade_date}
        </span>
        <span
          className={cn(
            "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
            inspection.boundState === "INSIDE"
              ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
              : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
          )}
        >
          {inspection.statusLabel}
        </span>
      </div>

      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="num-tabular text-base font-semibold text-[var(--text-primary)]">
          {inspection.clampedPrice.toFixed(decimals)}
        </span>
        <div className="num-tabular text-right text-[10px]">
          <span className={getDeltaTextClass(inspection.vsPrevClosePct)}>
            较昨收 {formatSignedPct(inspection.vsPrevClosePct)}
          </span>
          <span className="ml-1.5 text-[var(--text-muted)]">
            / 较开 {formatSignedPct(inspection.vsOpenPct)}
          </span>
        </div>
      </div>

      <div className="mt-2">
        <div className="relative h-1.5 w-full rounded-full bg-[var(--surface-muted)]">
          <div
            style={{ width: `${inspection.clampedPosPct}%` }}
            className="h-full rounded-full bg-[var(--accent)]/60"
          />
          <div
            style={{ left: `calc(${inspection.clampedPosPct}% - 3px)` }}
            className="absolute -top-0.5 h-2.5 w-1.5 rounded-full bg-[var(--accent)]"
          />
        </div>
        <div className="num-tabular mt-1 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
          <span>距下界 +{inspection.distFromLow.toFixed(decimals)}</span>
          <span>距上界 -{inspection.distToHigh.toFixed(decimals)}</span>
        </div>
      </div>

      <div className="num-tabular mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[var(--hairline)] pt-2 text-[10px]">
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">上界(高)</span>
          <strong className="text-[var(--text-primary)]">{bar.high.toFixed(decimals)}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">下界(低)</span>
          <strong className="text-[var(--text-primary)]">{bar.low.toFixed(decimals)}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">开盘</span>
          <span className="text-[var(--text-secondary)]">{bar.open.toFixed(decimals)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">收盘</span>
          <span className={getDeltaTextClass(bar.change_pct)}>{bar.close.toFixed(decimals)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">日振幅</span>
          <span className="text-[var(--text-secondary)]">
            {(inspection.amplitudePct * 100).toFixed(2)}%
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">成交额</span>
          <span className="text-[var(--text-secondary)]">{formatCompactAmount(bar.amount)}</span>
        </div>
      </div>

      {barTrades.length > 0 ? (
        <div className="mt-2 space-y-1 border-t border-[var(--hairline)] pt-2 text-[10px]">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span>该柱买卖记录</span>
            <span>点击徽章可编辑</span>
          </div>
          {barTrades.slice(0, 4).map((tr) => (
            <div key={tr.id} className="num-tabular flex items-center justify-between gap-2">
              <span className="flex items-center gap-1">
                <span
                  className={cn(
                    "inline-flex h-3.5 w-3.5 items-center justify-center rounded text-[9px] font-bold text-white",
                    tr.side === "BUY" ? "bg-emerald-600" : "bg-orange-600",
                  )}
                >
                  {tr.side === "BUY" ? "B" : "S"}
                </span>
                <span className="font-medium text-[var(--text-primary)]">
                  {Number(tr.price).toFixed(decimals)}
                </span>
              </span>
              <span className="text-[var(--text-muted)]">
                {tr.quantity ? `×${tr.quantity}` : "仅标记"}
              </span>
            </div>
          ))}
          {barTrades.length > 4 ? (
            <div className="text-right text-[var(--text-muted)]">
              还有 {barTrades.length - 4} 笔，点击徽章查看
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
