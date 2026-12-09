"use client";

import { ArrowLeftRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { formatAssetPrice } from "../../format";
import type { AssetType, TradeRecord, TradeSide } from "../../mock-data";

interface AssetTradeRecordsCardProps {
  assetType: AssetType;
  records: TradeRecord[];
  onAdd: () => void;
  onEdit: (record: TradeRecord) => void;
  onDelete: (tradeId: string) => void;
}

/**
 * 标的个人买卖操作流水管理卡（支持汇总统计、方向筛选、行内编辑与删除）。
 */
export function AssetTradeRecordsCard({
  assetType,
  records,
  onAdd,
  onEdit,
  onDelete,
}: AssetTradeRecordsCardProps) {
  const [sideFilter, setSideFilter] = useState<"ALL" | TradeSide>("ALL");

  const buyRecords = records.filter((r) => r.side === "BUY");
  const sellCount = records.length - buyRecords.length;
  const lastTradeDate = records[0]?.trade_date ?? "--";

  let buyAmountSum = 0;
  let buyQtySum = 0;
  for (const r of buyRecords) {
    if (!r.quantity) continue;
    const q = Number(r.quantity);
    const p = Number(r.price);
    if (q > 0 && p > 0) {
      buyAmountSum += p * q;
      buyQtySum += q;
    }
  }
  const avgBuyPrice = buyQtySum > 0 ? buyAmountSum / buyQtySum : null;

  const visibleRecords =
    sideFilter === "ALL" ? records : records.filter((item) => item.side === sideFilter);

  return (
    <section className="surface-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] text-[var(--text-secondary)]">
            <ArrowLeftRight className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold">个人买卖记录与 K 线标记</h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              跨分组共享真实操作流水，自动同步叠加至上方日 K / 周 K / 月 K（同柱同向聚合为 B×N /
              S×N）
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onAdd}
          style={{ borderRadius: "var(--radius-control)" }}
          className="inline-flex items-center gap-1.5 bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>记一笔买卖</span>
        </button>
      </div>

      {/* 摘要统计与方向筛选 */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="num-tabular flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
          <span>
            买入{" "}
            <strong className="text-emerald-600 dark:text-emerald-400">{buyRecords.length}</strong>{" "}
            笔 · 卖出 <strong className="text-orange-600 dark:text-orange-400">{sellCount}</strong>{" "}
            笔
          </span>
          <span>
            最近操作 <strong className="text-[var(--text-primary)]">{lastTradeDate}</strong>
          </span>
          <span>
            含数量买入均价参考{" "}
            <strong className="text-[var(--text-primary)]">
              {avgBuyPrice !== null ? formatAssetPrice(avgBuyPrice, assetType) : "--"}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] p-0.5 text-[11px]">
          {(
            [
              { value: "ALL", label: `全部 (${records.length})` },
              { value: "BUY", label: `买入 (${buyRecords.length})` },
              { value: "SELL", label: `卖出 (${sellCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setSideFilter(tab.value)}
              className={cn(
                "rounded-full px-2.5 py-1 font-medium transition-colors",
                sideFilter === tab.value
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-[var(--shadow-s)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {visibleRecords.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-[var(--hairline)] px-4 py-7 text-center text-xs text-[var(--text-muted)]">
          暂无匹配的买卖记录。点击右上角「记一笔买卖」即可写入并实时在 K 线图上生成 B/S 标注。
        </div>
      ) : (
        <div className="mt-3.5 divide-y divide-[var(--hairline)] rounded-xl border border-[var(--hairline)] bg-[var(--surface)]">
          {visibleRecords.map((record) => {
            const isBuy = record.side === "BUY";
            return (
              <div
                key={record.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors hover:bg-[var(--surface-muted)]/45"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                  <span
                    className={cn(
                      "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white",
                      isBuy ? "bg-emerald-600" : "bg-orange-600",
                    )}
                  >
                    {isBuy ? "B" : "S"}
                  </span>
                  <span className="font-mono-code text-[var(--text-secondary)]">
                    {record.trade_date}
                  </span>
                  <span className="num-tabular font-semibold text-[var(--text-primary)]">
                    {formatAssetPrice(record.price, assetType)}
                  </span>
                  <span className="num-tabular rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    {record.quantity ? `${record.quantity} 股/份` : "仅点位标记"}
                  </span>
                  {record.fee ? (
                    <span className="num-tabular text-[11px] text-[var(--text-muted)]">
                      费用 {record.fee}
                    </span>
                  ) : null}
                  {record.note ? (
                    <span className="min-w-0 truncate text-[11px] text-[var(--text-secondary)]">
                      {record.note}
                    </span>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onEdit(record)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>编辑</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(record.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-rose-500/12 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>删除</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
