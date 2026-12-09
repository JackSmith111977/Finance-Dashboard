"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { AssetSummary, TradeRecord, TradeSide } from "../../mock-data";
import type { TradeRecordInput } from "../../use-watchlist-demo-store";

interface TradeRecordModalProps {
  asset: AssetSummary;
  defaultDate: string;
  defaultPrice: string;
  editingRecord: TradeRecord | null;
  presetDate?: string | null;
  presetPrice?: string | null;
  onClose: () => void;
  onSave: (input: TradeRecordInput, editingId?: string) => void;
}

/**
 * 新增或编辑单笔买卖记录弹窗（价格固定按原始未复权成交价口径校验与保存）。
 */
export function TradeRecordModal({
  asset,
  defaultDate,
  defaultPrice,
  editingRecord,
  presetDate,
  presetPrice,
  onClose,
  onSave,
}: TradeRecordModalProps) {
  const [side, setSide] = useState<TradeSide>(editingRecord?.side ?? "BUY");
  const [tradeDate, setTradeDate] = useState(
    editingRecord?.trade_date ?? presetDate ?? defaultDate,
  );
  const [price, setPrice] = useState(
    editingRecord ? String(Number(editingRecord.price)) : (presetPrice ?? defaultPrice),
  );
  const [quantity, setQuantity] = useState(editingRecord?.quantity ?? "");
  const [fee, setFee] = useState(editingRecord?.fee ?? "");
  const [note, setNote] = useState(editingRecord?.note ?? "");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const dateVal = tradeDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      setErrorMsg("请选择有效的交易日期（YYYY-MM-DD）");
      return;
    }
    const priceNum = Number(price);
    if (!price.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      setErrorMsg("成交价必须为大于 0 的有效数字");
      return;
    }

    const qtyTrimmed = quantity.trim();
    if (qtyTrimmed) {
      const qtyNum = Number(qtyTrimmed);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        setErrorMsg("成交数量留空或必须大于 0");
        return;
      }
    }

    const feeTrimmed = fee.trim();
    if (feeTrimmed) {
      const feeNum = Number(feeTrimmed);
      if (!Number.isFinite(feeNum) || feeNum < 0) {
        setErrorMsg("手续费留空或必须大于等于 0");
        return;
      }
    }

    onSave(
      {
        side,
        trade_date: dateVal,
        price: priceNum.toFixed(4),
        quantity: qtyTrimmed ? String(Number(qtyTrimmed)) : null,
        fee: feeTrimmed ? Number(feeTrimmed).toFixed(2) : null,
        note: note.trim() || null,
      },
      editingRecord?.id,
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <form
        onSubmit={handleSubmit}
        style={{ boxShadow: "var(--shadow-floating)" }}
        className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-5 text-xs"
      >
        <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {editingRecord ? "编辑买卖记录" : "记一笔买卖操作"}
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              {asset.name} ({asset.exchange}:{asset.symbol}) · 跨分组全局共享
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              交易方向
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    value: "BUY",
                    label: "买入 (B)",
                    activeCls: "border-emerald-600 bg-emerald-600 text-white",
                  },
                  {
                    value: "SELL",
                    label: "卖出 (S)",
                    activeCls: "border-orange-600 bg-orange-600 text-white",
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSide(opt.value)}
                  className={cn(
                    "rounded-xl border px-3 py-2 font-semibold transition-colors",
                    side === opt.value
                      ? opt.activeCls
                      : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                交易日期 *
              </label>
              <input
                type="date"
                value={tradeDate}
                onChange={(e) => setTradeDate(e.target.value)}
                className="num-tabular w-full rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                原始成交价 ({asset.currency}) *
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="例如 1498.20"
                className="num-tabular w-full rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                required
              />
            </div>
          </div>

          <p className="rounded-lg bg-[var(--surface-muted)]/75 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
            请录入真实成交时的未复权价格；切换前/后复权看图时，徽章仍精准锚定对应交易日柱位。
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                数量（股/份，选填）
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="留空仅做点位标记"
                className="num-tabular w-full rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                手续费（{asset.currency}，选填）
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                placeholder="0.00"
                className="num-tabular w-full rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              操作备注（选填，最多 500 字）
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="记录买入/卖出触发理由、估值水位或仓位纪律..."
              className="w-full resize-none rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          {errorMsg ? (
            <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          ) : null}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-[var(--hairline)] pt-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-4 py-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            取消
          </button>
          <button
            type="submit"
            className="rounded-xl bg-[var(--accent)] px-4 py-1.5 font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90"
          >
            {editingRecord ? "保存修改" : "保存记录"}
          </button>
        </div>
      </form>
    </div>
  );
}
