"use client";

import { AlertTriangle, X } from "lucide-react";
import { useMemo, useState } from "react";

import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import type { AssetSummary, KlineBar, TradeRecord, TradeSide } from "../../mock-data";
import type { TradeRecordInput } from "../../use-watchlist-demo-store";
import {
  evaluateTradePrice,
  getBarEstimatedAvgPrice,
  getLocalTodayDate,
  getLotSizeHint,
} from "./trade-validation";

interface TradeRecordModalProps {
  asset: AssetSummary;
  dailyBars: KlineBar[];
  defaultDate: string;
  defaultPrice: string;
  editingRecord: TradeRecord | null;
  presetDate?: string | null;
  presetPrice?: string | null;
  onClose: () => void;
  onSave: (
    input: TradeRecordInput,
    editingId?: string,
    confirmOutOfRange?: boolean,
  ) => void | Promise<void>;
}

/**
 * 新增或编辑单笔买卖记录弹窗（基于当日未复权日线 [low, high] 执行方案 1 分层约束）。
 */
export function TradeRecordModal({
  asset,
  dailyBars,
  defaultDate,
  defaultPrice,
  editingRecord,
  presetDate,
  presetPrice,
  onClose,
  onSave,
}: TradeRecordModalProps) {
  const decimals = asset.asset_type === "ETF" ? 3 : 2;
  const maxDate = useMemo(() => getLocalTodayDate(), []);
  const dailyBarMap = useMemo(
    () => new Map(dailyBars.map((bar) => [bar.trade_date, bar])),
    [dailyBars],
  );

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
  const [confirmOutOfRange, setConfirmOutOfRange] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverNeedsConfirm, setServerNeedsConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const validation = useMemo(
    () =>
      evaluateTradePrice({
        dateVal: tradeDate,
        priceStr: price,
        dailyBarMap,
        maxDate,
        decimals,
      }),
    [dailyBarMap, decimals, maxDate, price, tradeDate],
  );
  const lotHint = getLotSizeHint(asset.asset_type, side, quantity);
  const refBar = validation.bar;

  const applyQuickPrice = (val: number) => {
    setPrice(val.toFixed(decimals));
    setConfirmOutOfRange(false);
    setServerNeedsConfirm(false);
    setErrorMsg(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (validation.level === "HARD_BLOCK") {
      setErrorMsg(validation.message);
      return;
    }

    const priceNum = Number(price);
    if (!price.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      setErrorMsg("成交价必须为大于 0 的有效数字");
      return;
    }

    if ((validation.level === "SOFT_WARN" || serverNeedsConfirm) && !confirmOutOfRange) {
      setErrorMsg("当前价格超出当日未复权区间，请先勾选下方特殊成交价二次确认后再保存");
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

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onSave(
        {
          side,
          trade_date: tradeDate.trim(),
          price: priceNum.toFixed(4),
          quantity: qtyTrimmed ? String(Number(qtyTrimmed)) : null,
          fee: feeTrimmed ? Number(feeTrimmed).toFixed(2) : null,
          note: note.trim() || null,
        },
        editingRecord?.id,
        confirmOutOfRange,
      );
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.errorCode === "PRICE_OUT_OF_DAILY_RANGE") {
          setServerNeedsConfirm(true);
        }
        setErrorMsg(err.formatWithTrace());
      } else {
        setErrorMsg(err instanceof Error ? err.message : "保存买卖记录失败");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <form
        onSubmit={handleSubmit}
        style={{ boxShadow: "var(--shadow-floating)" }}
        className="relative z-10 max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-5 text-xs"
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
                max={maxDate}
                value={tradeDate}
                onChange={(e) => {
                  setTradeDate(e.target.value);
                  setConfirmOutOfRange(false);
                  setServerNeedsConfirm(false);
                  setErrorMsg(null);
                }}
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
                onChange={(e) => {
                  setPrice(e.target.value);
                  setConfirmOutOfRange(false);
                  setServerNeedsConfirm(false);
                  setErrorMsg(null);
                }}
                placeholder="例如 1498.20"
                className="num-tabular w-full rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                required
              />
            </div>
          </div>

          {refBar ? (
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-3 py-2 text-[11px]">
              <div className="num-tabular flex flex-wrap items-center justify-between gap-1 text-[var(--text-secondary)]">
                <span>
                  当日未复权区间：
                  <strong className="text-[var(--text-primary)]">
                    {refBar.low.toFixed(decimals)} ~ {refBar.high.toFixed(decimals)}
                  </strong>
                </span>
                <span className="text-[var(--text-muted)]">
                  开 {refBar.open.toFixed(decimals)} / 收 {refBar.close.toFixed(decimals)}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-[var(--text-muted)]">快捷填入：</span>
                {[
                  { label: "开盘", val: refBar.open },
                  { label: "收盘", val: refBar.close },
                  { label: "均价", val: getBarEstimatedAvgPrice(refBar) },
                ].map((quick) => (
                  <button
                    key={quick.label}
                    type="button"
                    onClick={() => applyQuickPrice(quick.val)}
                    className="num-tabular rounded-md border border-[var(--hairline)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                  >
                    {quick.label} {quick.val.toFixed(decimals)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="rounded-lg bg-[var(--surface-muted)]/75 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
              {validation.level === "NO_BAR" && validation.message
                ? validation.message
                : "请录入真实成交时的未复权价格；切换前/后复权看图时，徽章仍精准锚定对应交易日柱位。"}
            </p>
          )}

          {(validation.level === "SOFT_WARN" && validation.message) || serverNeedsConfirm ? (
            <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[11px] text-amber-800 dark:text-amber-300">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {validation.message ?? "后端校验提示该成交价超出当日未复权区间，请确认后继续"}
                </span>
              </div>
              <label className="flex cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={confirmOutOfRange}
                  onChange={(e) => {
                    setConfirmOutOfRange(e.target.checked);
                    setErrorMsg(null);
                  }}
                  className="h-3.5 w-3.5 rounded accent-amber-600"
                />
                <span>确认按特殊成交价录入（大宗交易 / 中签 / 成本调整）</span>
              </label>
            </div>
          ) : null}

          {validation.level === "HARD_BLOCK" && validation.message ? (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {validation.message}
            </div>
          ) : null}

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

          {lotHint ? <p className="text-[11px] text-[var(--text-muted)]">{lotHint}</p> : null}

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

          {errorMsg && validation.level !== "HARD_BLOCK" ? (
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
            disabled={submitting || validation.level === "HARD_BLOCK"}
            className="rounded-xl bg-[var(--accent)] px-4 py-1.5 font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? "保存中..." : editingRecord ? "保存修改" : "保存记录"}
          </button>
        </div>
      </form>
    </div>
  );
}
