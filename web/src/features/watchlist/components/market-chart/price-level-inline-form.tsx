"use client";

import { X } from "lucide-react";
import { useState } from "react";

import type { PriceLevelItem, PriceLevelKind } from "../../mock-data";

interface PriceLevelInlineFormProps {
  initialPrice: string;
  onSave: (item: PriceLevelItem) => void;
  onCancel: () => void;
}

const KIND_META: Record<PriceLevelKind, { label: string; color: string }> = {
  SUPPORT: { label: "支撑位", color: "#10b981" },
  RESISTANCE: { label: "压力位", color: "#ef4444" },
  CUSTOM: { label: "自定义", color: "#3b82f6" },
};

/**
 * 水平支撑/压力参考线快捷录入条（内联于图表顶部，持久化至 user_asset_meta.price_levels）。
 */
export function PriceLevelInlineForm({
  initialPrice,
  onSave,
  onCancel,
}: PriceLevelInlineFormProps) {
  const [price, setPrice] = useState(initialPrice);
  const [kind, setKind] = useState<PriceLevelKind>("SUPPORT");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(price);
    if (!Number.isFinite(num) || num <= 0) {
      setError("请输入大于 0 的有效价位");
      return;
    }
    const meta = KIND_META[kind];
    onSave({
      id: `lvl_${Date.now().toString(36)}`,
      price: num.toFixed(4),
      label: label.trim() || meta.label,
      kind,
      color: meta.color,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/45 px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-[var(--text-secondary)]">添加水平参考线:</span>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as PriceLevelKind)}
          className="rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-xs outline-none"
        >
          <option value="SUPPORT">支撑位 (绿)</option>
          <option value="RESISTANCE">压力位 (红)</option>
          <option value="CUSTOM">自定义 (蓝)</option>
        </select>
        <input
          type="number"
          step="any"
          min="0.0001"
          value={price}
          onChange={(e) => {
            setPrice(e.target.value);
            setError(null);
          }}
          placeholder="价位"
          className="num-tabular w-24 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
        />
        <input
          type="text"
          maxLength={32}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="备注标签（如 年线支撑）"
          className="w-36 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
        />
        {error ? <span className="text-[11px] text-rose-500">{error}</span> : null}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="submit"
          className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-foreground)]"
        >
          保存
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
          title="取消"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </form>
  );
}
