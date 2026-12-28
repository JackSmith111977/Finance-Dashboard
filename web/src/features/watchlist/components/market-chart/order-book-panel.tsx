"use client";

import { Clock } from "lucide-react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { cn } from "@/lib/utils";

import { formatDecimal, formatSignedPct, getDeltaTextClass } from "../../format";
import type { OrderBookLevel, RealtimeSnapshot } from "../../mock-data";

interface OrderBookPanelProps {
  snapshot: RealtimeSnapshot | null | undefined;
  prevClose: number;
  decimals: number;
}

const ASK_LABELS = ["卖一", "卖二", "卖三", "卖四", "卖五"];
const BID_LABELS = ["买一", "买二", "买三", "买四", "买五"];

function formatLots(lots: number | null | undefined): string {
  if (lots === null || lots === undefined || !Number.isFinite(lots)) return "--";
  if (Math.abs(lots) >= 100_000) return `${(lots / 10_000).toFixed(1)}万`;
  return String(lots);
}

function OrderLevelRow({
  label,
  level,
  prevClose,
  decimals,
  maxVol,
  side,
}: {
  label: string;
  level: OrderBookLevel | undefined;
  prevClose: number;
  decimals: number;
  maxVol: number;
  side: "ask" | "bid";
}) {
  const priceNum = level ? Number(level.price) : NaN;
  const volNum = level?.volume ?? 0;
  const barPct = maxVol > 0 && volNum > 0 ? Math.min(100, (volNum / maxVol) * 100) : 0;
  const deltaVal = Number.isFinite(priceNum) && prevClose > 0 ? priceNum - prevClose : 0;

  return (
    <div className="relative flex h-5 items-center justify-between overflow-hidden rounded px-1.5 text-[11px]">
      {barPct > 0 ? (
        <div
          aria-hidden="true"
          style={{ width: `${barPct}%` }}
          className={cn(
            "pointer-events-none absolute top-0.5 right-0 bottom-0.5 rounded-l opacity-18 transition-all",
            side === "ask" ? "bg-[var(--down)]" : "bg-[var(--up)]",
          )}
        />
      ) : null}
      <span className="relative z-10 w-7 shrink-0 text-[10px] text-[var(--text-muted)]">
        {label}
      </span>
      <span
        className={cn(
          "num-tabular relative z-10 font-medium",
          level && Number.isFinite(priceNum)
            ? getDeltaTextClass(deltaVal)
            : "text-[var(--text-muted)]",
        )}
      >
        {level && Number.isFinite(priceNum) ? priceNum.toFixed(decimals) : "--"}
      </span>
      <span className="num-tabular relative z-10 min-w-[40px] text-right text-[var(--text-secondary)]">
        {level ? formatLots(volNum) : "--"}
      </span>
    </div>
  );
}

/**
 * 分钟级五档买卖盘口面板（卖五至买五深度条 + 委比/委差 + 外盘/内盘）。
 */
export function OrderBookPanel({ snapshot, prevClose, decimals }: OrderBookPanelProps) {
  const asks = snapshot?.asks ?? [];
  const bids = snapshot?.bids ?? [];
  const hasLevels = asks.length > 0 || bids.length > 0;

  const timeTag = snapshot?.as_of_time ? snapshot.as_of_time.slice(11, 19) : null;
  const maxVol = Math.max(1, ...asks.map((x) => x.volume), ...bids.map((x) => x.volume));

  const outerVol = snapshot?.outer_vol ?? null;
  const innerVol = snapshot?.inner_vol ?? null;
  const totalIO = outerVol !== null && innerVol !== null ? Math.max(0, outerVol + innerVol) : 0;
  const outerPct = totalIO > 0 && outerVol !== null ? (outerVol / totalIO) * 100 : 50;

  const askRows = [4, 3, 2, 1, 0];
  const bidRows = [0, 1, 2, 3, 4];

  const bidAskDiff = snapshot?.bid_ask_diff ?? null;
  const bidAskRatio = snapshot?.bid_ask_ratio ?? null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1 text-[10px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          <span>{timeTag ? `快照 ${timeTag}` : "实时盘口"}</span>
        </span>
        <span className="rounded bg-[var(--surface-muted)] px-1 py-0.5 text-[9px]">分钟级</span>
      </div>

      {!hasLevels ? (
        <div className="rounded-lg border border-dashed border-[var(--hairline)] px-2.5 py-6 text-center text-[11px] leading-relaxed text-[var(--text-muted)]">
          暂无五档盘口快照
          <div className="mt-1 text-[10px]">非交易时段或当前通道暂未返回盘口档位</div>
        </div>
      ) : (
        <>
          {/* 卖五 → 卖一 */}
          <div className="space-y-0.5">
            {askRows.map((idx) => (
              <OrderLevelRow
                key={`ask_${idx}`}
                label={ASK_LABELS[idx]}
                level={asks[idx]}
                prevClose={prevClose}
                decimals={decimals}
                maxVol={maxVol}
                side="ask"
              />
            ))}
          </div>

          <div className="border-t border-dashed border-[var(--hairline)]" />

          {/* 买一 → 买五 */}
          <div className="space-y-0.5">
            {bidRows.map((idx) => (
              <OrderLevelRow
                key={`bid_${idx}`}
                label={BID_LABELS[idx]}
                level={bids[idx]}
                prevClose={prevClose}
                decimals={decimals}
                maxVol={maxVol}
                side="bid"
              />
            ))}
          </div>

          {/* 委比 / 委差 */}
          <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)]/45 px-2 py-1.5 text-[10px]">
            <div>
              <div className="flex items-center text-[var(--text-muted)]">
                <span>委比</span>
                <GlossaryTip termKey="bid_ask_ratio" size="xs" />
              </div>
              <div
                className={cn(
                  "num-tabular font-semibold",
                  bidAskRatio !== null
                    ? getDeltaTextClass(bidAskRatio)
                    : "text-[var(--text-muted)]",
                )}
              >
                {bidAskRatio !== null ? formatSignedPct(bidAskRatio, true, 1) : "--"}
              </div>
            </div>
            <div className="text-right">
              <div className="flex items-center justify-end text-[var(--text-muted)]">
                <span>委差</span>
                <GlossaryTip termKey="bid_ask_diff" size="xs" />
              </div>
              <div
                className={cn(
                  "num-tabular font-semibold",
                  bidAskDiff !== null ? getDeltaTextClass(bidAskDiff) : "text-[var(--text-muted)]",
                )}
              >
                {bidAskDiff !== null
                  ? `${bidAskDiff > 0 ? "+" : ""}${formatLots(bidAskDiff)}`
                  : "--"}
              </div>
            </div>
          </div>

          {/* 外盘 / 内盘对比条 */}
          {outerVol !== null || innerVol !== null ? (
            <div className="space-y-1 px-0.5 text-[10px]">
              <div className="num-tabular flex items-center justify-between">
                <span className="inline-flex items-center text-[var(--up)]">
                  外 {formatLots(outerVol)}
                  <GlossaryTip termKey="outer_inner_vol" size="xs" />
                </span>
                <span className="text-[var(--down)]">内 {formatLots(innerVol)}</span>
              </div>
              <div className="flex h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div style={{ width: `${outerPct}%` }} className="bg-[var(--up)]" />
                <div style={{ width: `${100 - outerPct}%` }} className="bg-[var(--down)]" />
              </div>
              {snapshot?.volume_ratio ? (
                <div className="num-tabular flex items-center justify-between text-[var(--text-muted)]">
                  <span className="inline-flex items-center">
                    量比
                    <GlossaryTip termKey="volume_ratio" size="xs" />
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {formatDecimal(snapshot.volume_ratio, 2)}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
