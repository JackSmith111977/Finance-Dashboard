"use client";

import { ChevronDown, ChevronUp } from "lucide-react";

import { cn } from "@/lib/utils";

import { formatCompactAmount, formatSignedPct, getDeltaTextClass } from "../../format";
import type { KlineBar } from "../../mock-data";
import type { CandleTradeGroup } from "./trade-markers";
import type { KlineCursorInspection } from "./types";

export interface CursorSubpaneSnapshot {
  volMa5: number | null;
  volMa10: number | null;
  dif: number | null;
  dea: number | null;
  macdHist: number | null;
  rsi6: number | null;
  rsi12: number | null;
  rsi24: number | null;
  k: number | null;
  d: number | null;
  j: number | null;
  turnoverRate: number | null;
}

interface KlineCursorTooltipProps {
  bar: KlineBar;
  inspection: KlineCursorInspection;
  decimals: number;
  position?: { left: number; top: number };
  embedded?: boolean;
  candleTrades?: CandleTradeGroup;
  subpaneSnapshot?: CursorSubpaneSnapshot | null;
  expanded?: boolean;
  pinned?: boolean;
  onToggleExpand?: () => void;
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  return v !== null && v !== undefined && Number.isFinite(v) ? v.toFixed(digits) : "--";
}

function fmtCompactVol(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return "--";
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}万`;
  return `${Math.round(v)}`;
}

/**
 * K 线单柱上下界定位浮卡（支持底部展开当日成交量均线与 MACD/RSI/KDJ/换手率副图数据）。
 */
export function KlineCursorTooltip({
  bar,
  inspection,
  decimals,
  position,
  embedded = false,
  candleTrades,
  subpaneSnapshot,
  expanded = false,
  pinned = false,
  onToggleExpand,
}: KlineCursorTooltipProps) {
  const barTrades = candleTrades ? [...candleTrades.buys, ...candleTrades.sells] : [];

  return (
    <div
      style={{
        ...(embedded || !position ? {} : { left: position.left, top: position.top }),
        boxShadow: "var(--shadow-floating)",
      }}
      className={cn(
        "rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)]/94 p-3 text-[11px] backdrop-blur-md",
        embedded ? "w-full" : "pointer-events-none absolute z-20 hidden w-[236px] sm:block",
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] pb-1.5">
        <div className="flex items-center gap-1.5">
          <span className="font-mono-code font-semibold text-[var(--text-primary)]">
            {bar.trade_date}
          </span>
          {pinned ? (
            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-medium text-emerald-600 dark:text-emerald-400">
              已固定
            </span>
          ) : null}
        </div>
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
          <span className="text-[var(--text-secondary)]">{bar.close.toFixed(decimals)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">振幅</span>
          <span className="text-[var(--text-secondary)]">
            {(inspection.amplitudePct * 100).toFixed(2)}%
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--text-muted)]">成交额</span>
          <span className="text-[var(--text-secondary)]">
            {formatCompactAmount(String(bar.amount))}
          </span>
        </div>
      </div>

      {barTrades.length > 0 ? (
        <div className="mt-2 border-t border-[var(--hairline)] pt-1.5 text-[10px]">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span>
              本柱买卖 · 买{candleTrades?.buys.length ?? 0} / 卖{candleTrades?.sells.length ?? 0}
            </span>
            <span>右键查明细</span>
          </div>
        </div>
      ) : null}

      {subpaneSnapshot ? (
        <div className="mt-2 border-t border-[var(--hairline)] pt-1.5">
          {expanded ? (
            <div className="num-tabular mb-1.5 space-y-1 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">量能</span>
                <span className="text-[var(--text-secondary)]">
                  量 {fmtCompactVol(bar.volume)} · M5 {fmtCompactVol(subpaneSnapshot.volMa5)} · M10{" "}
                  {fmtCompactVol(subpaneSnapshot.volMa10)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">MACD</span>
                <span>
                  <span className="text-[#3b82f6]">DIF {fmtNum(subpaneSnapshot.dif, 3)}</span>
                  <span className="mx-1 text-[#f59e0b]">DEA {fmtNum(subpaneSnapshot.dea, 3)}</span>
                  <span className="text-[var(--text-secondary)]">
                    柱 {fmtNum(subpaneSnapshot.macdHist, 3)}
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">RSI</span>
                <span>
                  <span className="text-[#3b82f6]">6:{fmtNum(subpaneSnapshot.rsi6, 1)}</span>
                  <span className="mx-1 text-[#f59e0b]">12:{fmtNum(subpaneSnapshot.rsi12, 1)}</span>
                  <span className="text-[#8b5cf6]">24:{fmtNum(subpaneSnapshot.rsi24, 1)}</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">KDJ</span>
                <span>
                  <span className="text-[#3b82f6]">K:{fmtNum(subpaneSnapshot.k, 1)}</span>
                  <span className="mx-1 text-[#f59e0b]">D:{fmtNum(subpaneSnapshot.d, 1)}</span>
                  <span className="text-[#ec4899]">J:{fmtNum(subpaneSnapshot.j, 1)}</span>
                </span>
              </div>
              {subpaneSnapshot.turnoverRate !== null ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">换手率</span>
                  <span className="text-[var(--text-secondary)]">
                    {(subpaneSnapshot.turnoverRate * 100).toFixed(2)}%
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {onToggleExpand ? (
            <button
              type="button"
              onClick={onToggleExpand}
              className="flex w-full items-center justify-center gap-1 rounded-md py-0.5 text-[10px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            >
              <span>{expanded ? "收起副图指标 (E)" : "展开当日副图指标 (E)"}</span>
              {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
