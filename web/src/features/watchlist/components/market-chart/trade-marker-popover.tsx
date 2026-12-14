"use client";

import { Pencil, Plus, Trash2, X } from "lucide-react";

import { cn } from "@/lib/utils";

import { formatAssetPrice } from "../../format";
import type { AssetType, TradeRecord } from "../../mock-data";
import type { CandleTradeGroup } from "./trade-markers";
import type { AdjustMode, ChartMode } from "./types";

interface TradeMarkerPopoverProps {
  group: CandleTradeGroup;
  assetType: AssetType;
  mode: ChartMode;
  adjust: AdjustMode;
  position?: { left: number; top: number };
  embedded?: boolean;
  defaultPrice: string;
  onMouseEnter?: () => void;
  onClose: () => void;
  onQuickAdd?: (presetDate: string, presetPrice: string) => void;
  onAddPriceLevel?: (price: string) => void;
  onEditTrade?: (record: TradeRecord) => void;
  onDeleteTrade?: (tradeId: string) => void;
}

/**
 * 右键 K 线柱或点击 B/S 聚合徽章后展示的同柱买卖记录与参考线快捷操作卡片。
 */
export function TradeMarkerPopover({
  group,
  assetType,
  mode,
  adjust,
  position,
  embedded = false,
  defaultPrice,
  onMouseEnter,
  onClose,
  onQuickAdd,
  onAddPriceLevel,
  onEditTrade,
  onDeleteTrade,
}: TradeMarkerPopoverProps) {
  const allTrades = [...group.buys, ...group.sells].sort(
    (a, b) => b.trade_date.localeCompare(a.trade_date) || b.created_at.localeCompare(a.created_at),
  );
  const periodLabel = mode === "1W" ? "周K归集" : mode === "1M" ? "月K归集" : "交易日";
  const presetPrice = allTrades[0]?.price ?? defaultPrice;

  return (
    <div
      style={{
        ...(embedded || !position ? {} : { left: position.left, top: position.top }),
        boxShadow: "var(--shadow-floating)",
      }}
      className={cn(
        "rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)]/96 p-3 text-xs backdrop-blur-md",
        embedded ? "w-full" : "absolute z-30 w-[296px] max-w-[calc(100%-16px)]",
      )}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseEnter={onMouseEnter}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] pb-2">
        <div className="flex items-center gap-2">
          <span className="font-mono-code font-semibold text-[var(--text-primary)]">
            {group.barDate}
          </span>
          <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
            {periodLabel} · 买{group.buys.length} / 卖{group.sells.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          title="关闭"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {adjust !== "none" && allTrades.length > 0 ? (
        <p className="mt-2 rounded-lg bg-[var(--surface-muted)]/75 px-2.5 py-1 text-[10px] text-[var(--text-muted)]">
          当前为{adjust === "qfq" ? "前复权" : "后复权"}视图，明细均展示原始未复权成交价。
        </p>
      ) : null}

      {allTrades.length === 0 ? (
        <div className="mt-2.5 rounded-xl border border-dashed border-[var(--hairline)] bg-[var(--surface)]/70 px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
          {mode === "1D" ? "当日" : "该周期"}暂无买卖记录
        </div>
      ) : (
        <div className="mt-2 max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
          {allTrades.map((item) => {
            const isBuy = item.side === "BUY";
            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--hairline)] bg-[var(--surface)] p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold text-white",
                        isBuy ? "bg-emerald-600" : "bg-orange-600",
                      )}
                    >
                      {isBuy ? "B" : "S"}
                    </span>
                    <span className="num-tabular font-semibold text-[var(--text-primary)]">
                      {formatAssetPrice(item.price, assetType)}
                    </span>
                    <span className="num-tabular text-[11px] text-[var(--text-secondary)]">
                      {item.quantity ? `× ${item.quantity}` : "仅标记"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                      {item.trade_date}
                    </span>
                    {onEditTrade ? (
                      <button
                        type="button"
                        onClick={() => onEditTrade(item)}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
                        title="编辑记录"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    ) : null}
                    {onDeleteTrade ? (
                      <button
                        type="button"
                        onClick={() => onDeleteTrade(item.id)}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-rose-500/12 hover:text-rose-600"
                        title="删除记录"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                </div>
                {item.note || item.fee ? (
                  <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
                    <span className="truncate">{item.note ?? "—"}</span>
                    {item.fee ? <span className="num-tabular shrink-0">费 {item.fee}</span> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {onQuickAdd || onAddPriceLevel ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--hairline)] pt-2">
          {onAddPriceLevel ? (
            <button
              type="button"
              onClick={() => onAddPriceLevel(defaultPrice)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3 w-3" />
              <span>加参考线 ({defaultPrice})</span>
            </button>
          ) : null}
          {onQuickAdd ? (
            <button
              type="button"
              onClick={() => onQuickAdd(group.barDate, presetPrice)}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-muted)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--hairline)]"
            >
              <Plus className="h-3 w-3" />
              <span>{allTrades.length === 0 ? "记一笔买卖" : "再记一笔"}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
