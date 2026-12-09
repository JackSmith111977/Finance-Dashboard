"use client";

import { BellRing, Palette, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { formatAssetPrice, formatSignedPct, getDeltaTextClass } from "../format";
import {
  DEMO_METRIC_CATALOG,
  PRESET_TAG_COLORS,
  type AlertRule,
  type AssetSummary,
  type AssetTag,
  type CompareOp,
  type DailyQuoteSnapshot,
  type UserAssetMeta,
} from "../mock-data";
import { AssetTagPill } from "./asset-tag-strip";

interface AssetMetaDrawerProps {
  open: boolean;
  asset: AssetSummary | null;
  quote: DailyQuoteSnapshot | null;
  meta: UserAssetMeta | null;
  onClose: () => void;
  onSave: (assetId: string, nextMeta: UserAssetMeta) => void;
}

const RULE_METRIC_OPTIONS: Array<{ id: string; label: string; hint: string }> = [
  { id: "close", label: "最新价 (close)", hint: "元" },
  { id: "change_pct", label: "日涨跌幅 (小数)", hint: "如 -0.0500" },
  { id: "pe_ttm", label: "PE-TTM", hint: "倍" },
  { id: "pb", label: "市净率 PB", hint: "倍" },
  ...DEMO_METRIC_CATALOG.filter((m) => m.alertable).map((m) => ({
    id: m.id,
    label: `${m.name} (${m.id})`,
    hint: "小数 0.20 = 20%",
  })),
];

function DrawerBody({
  asset,
  quote,
  initialMeta,
  onClose,
  onSave,
}: {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot;
  initialMeta: UserAssetMeta;
  onClose: () => void;
  onSave: (assetId: string, nextMeta: UserAssetMeta) => void;
}) {
  const [tags, setTags] = useState<AssetTag[]>(initialMeta.tags);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftColor, setDraftColor] = useState(PRESET_TAG_COLORS[0].hex);
  const [note, setNote] = useState(initialMeta.note ?? "");
  const [buyPrice, setBuyPrice] = useState(initialMeta.target_buy_price ?? "");
  const [sellPrice, setSellPrice] = useState(initialMeta.target_sell_price ?? "");
  const [rules, setRules] = useState<AlertRule[]>(initialMeta.alert_rules);

  const closeNum = Number(quote.close);
  const buyNum = buyPrice.trim() ? Number(buyPrice) : null;
  const sellNum = sellPrice.trim() ? Number(sellPrice) : null;
  const buyGap = buyNum && buyNum > 0 ? (closeNum - buyNum) / buyNum : null;
  const sellGap = sellNum && sellNum > 0 ? (closeNum - sellNum) / sellNum : null;

  const handleAddTag = () => {
    const trimmed = draftLabel.trim();
    if (!trimmed) return;
    setTags((prev) => {
      const exists = prev.some((t) => t.label === trimmed);
      if (exists) {
        return prev.map((t) => (t.label === trimmed ? { label: trimmed, color: draftColor } : t));
      }
      return [...prev, { label: trimmed, color: draftColor }];
    });
    setDraftLabel("");
  };

  const handleRemoveTag = (label: string) => {
    setTags((prev) => prev.filter((t) => t.label !== label));
  };

  const addRule = () => {
    setRules((prev) => [
      ...prev,
      {
        id: `rule_${prev.length + 1}_${rules.length}`,
        metric: "pe_ttm_pct_5y",
        op: "<=",
        value: "0.2000",
        enabled: true,
        label: "5年低估机会",
      },
    ]);
  };

  const updateRule = (idx: number, patch: Partial<AlertRule>) => {
    setRules((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const removeRule = (idx: number) => {
    setRules((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSave(asset.asset_id, {
      tags,
      note: note.trim() || null,
      target_buy_price: buyNum && buyNum > 0 ? buyNum.toFixed(4) : null,
      target_sell_price: sellNum && sellNum > 0 ? sellNum.toFixed(4) : null,
      alert_rules: rules.filter((r) => r.value.trim() !== ""),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} className="flex h-full flex-col">
      <div className="flex items-start justify-between border-b border-[var(--hairline)] px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold">{asset.name}</h3>
            <span className="font-mono-code rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
              {asset.symbol}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            方案 A · 本页修改跨所有自选分组与详细页共享唯一元信息源
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          aria-label="关闭抽屉"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {/* 当前现价参考 */}
        <div className="flex items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] px-4 py-3 text-xs">
          <span className="text-[var(--text-secondary)]">最新参考价（未复权）</span>
          <span className="num-tabular text-base font-semibold">
            {formatAssetPrice(quote.close, asset.asset_type)} {asset.currency}
          </span>
        </div>

        {/* 目标买/卖价 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              目标买入参考价
            </label>
            <input
              type="number"
              step="0.0001"
              min="0"
              value={buyPrice}
              onChange={(e) => setBuyPrice(e.target.value)}
              placeholder="留空即清除"
              className="num-tabular mt-1.5 w-full rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              当前偏离：
              <span className={cn("num-tabular font-medium", getDeltaTextClass(buyGap))}>
                {formatSignedPct(buyGap)}
              </span>
              {buyGap !== null && buyGap <= 0 ? (
                <span className="ml-1 text-emerald-600 dark:text-emerald-400">· 已入击球区</span>
              ) : null}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              目标止盈 / 警戒价
            </label>
            <input
              type="number"
              step="0.0001"
              min="0"
              value={sellPrice}
              onChange={(e) => setSellPrice(e.target.value)}
              placeholder="留空即清除"
              className="num-tabular mt-1.5 w-full rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              当前偏离：
              <span className={cn("num-tabular font-medium", getDeltaTextClass(sellGap))}>
                {formatSignedPct(sellGap)}
              </span>
              {sellGap !== null && sellGap >= 0 ? (
                <span className="ml-1 text-amber-600 dark:text-amber-400">· 已触达警戒</span>
              ) : null}
            </div>
          </div>
        </div>

        {/* 自定义彩色标签（预设色 + 调色盘 + 文字） */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              自定义标签（颜色 + 文字）
            </label>
            <span className="text-[11px] text-[var(--text-muted)]">点击已有标签可改色</span>
          </div>

          {/* 已有标签列表 */}
          <div className="flex flex-wrap gap-1.5">
            {tags.length > 0 ? (
              tags.map((tag) => (
                <AssetTagPill
                  key={tag.label}
                  tag={tag}
                  size="sm"
                  onClick={() => {
                    setDraftLabel(tag.label);
                    setDraftColor(tag.color);
                  }}
                  onRemove={() => handleRemoveTag(tag.label)}
                />
              ))
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">
                暂未添加标签，可在下方选择颜色并输入名称
              </span>
            )}
          </div>

          {/* 添加 / 改色工具栏 */}
          <div className="space-y-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/60 p-3">
            <div className="flex items-center gap-2">
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/10 dark:border-white/20"
                style={{ backgroundColor: draftColor }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder="输入标签文字，如：高股息、击球区"
                className="min-w-0 flex-1 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={handleAddTag}
                disabled={!draftLabel.trim()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-foreground)] transition-opacity disabled:opacity-40"
              >
                <Plus className="h-3 w-3" />
                {tags.some((t) => t.label === draftLabel.trim()) ? "更新" : "添加"}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {PRESET_TAG_COLORS.map((preset) => {
                  const selected = draftColor.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setDraftColor(preset.hex)}
                      title={`${preset.name} (${preset.hex})`}
                      aria-label={`预设颜色 ${preset.name}`}
                      style={{ backgroundColor: preset.hex }}
                      className={cn(
                        "h-5 w-5 rounded-full transition-transform",
                        selected
                          ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface-muted)]"
                          : "opacity-85 hover:opacity-100",
                      )}
                    />
                  );
                })}
              </div>

              <label
                title="打开系统调色盘自定义任意颜色"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
              >
                <Palette className="h-3 w-3" />
                <span>调色盘</span>
                <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                  {draftColor.toUpperCase()}
                </span>
                <input
                  type="color"
                  value={draftColor}
                  onChange={(e) => setDraftColor(e.target.value)}
                  className="sr-only"
                  aria-label="自定义标签调色盘"
                />
              </label>
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            观察备忘（简短锚点）
          </label>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="记录你的买点逻辑或核心观察指标..."
            className="mt-1.5 w-full resize-none rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
          />
        </div>

        {/* 扩展提醒规则 */}
        <div className="border-t border-[var(--hairline)] pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <BellRing className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>指标提醒规则（支持派生指标）</span>
            </div>
            <button
              type="button"
              onClick={addRule}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium transition-colors hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3 w-3" />
              新增规则
            </button>
          </div>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            上方目标买/卖价命中时将自动汇入提醒列表，无需在此重复配置。
          </p>

          <div className="mt-3 space-y-2.5">
            {rules.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--hairline)] px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                暂无额外指标提醒规则
              </div>
            ) : (
              rules.map((rule, idx) => (
                <div
                  key={rule.id}
                  className="space-y-2 rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={rule.label}
                      onChange={(e) => updateRule(idx, { label: e.target.value })}
                      placeholder="规则名称"
                      className="min-w-0 flex-1 rounded border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-xs outline-none"
                    />
                    <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) => updateRule(idx, { enabled: e.target.checked })}
                      />
                      启用
                    </label>
                    <button
                      type="button"
                      onClick={() => removeRule(idx)}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-rose-500"
                      aria-label="删除规则"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-12 gap-2">
                    <select
                      value={rule.metric}
                      onChange={(e) => updateRule(idx, { metric: e.target.value })}
                      className="col-span-6 rounded border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-xs outline-none"
                    >
                      {RULE_METRIC_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={rule.op}
                      onChange={(e) => updateRule(idx, { op: e.target.value as CompareOp })}
                      className="col-span-2 rounded border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-xs outline-none"
                    >
                      <option value="<=">&le;</option>
                      <option value=">=">&ge;</option>
                      <option value="<">&lt;</option>
                      <option value=">">&gt;</option>
                    </select>
                    <input
                      type="text"
                      value={rule.value}
                      onChange={(e) => updateRule(idx, { value: e.target.value })}
                      placeholder="0.2000"
                      className="num-tabular font-mono-code col-span-4 rounded border border-[var(--hairline)] bg-[var(--surface)] px-2 py-1 text-xs outline-none"
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-[var(--hairline)] px-5 py-3.5">
        <button
          type="button"
          onClick={onClose}
          style={{ borderRadius: "var(--radius-control)" }}
          className="border border-[var(--hairline)] bg-[var(--surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          取消
        </button>
        <button
          type="submit"
          style={{ borderRadius: "var(--radius-control)" }}
          className="bg-[var(--accent)] px-5 py-1.5 text-xs font-medium text-[var(--accent-foreground)] shadow-[var(--shadow-s)]"
        >
          保存观测设定
        </button>
      </div>
    </form>
  );
}

/**
 * 右侧滑出观测设定抽屉（380ms var(--ease-out-expo)）。
 */
export function AssetMetaDrawer({
  open,
  asset,
  quote,
  meta,
  onClose,
  onSave,
}: AssetMetaDrawerProps) {
  if (!open || !asset || !quote) return null;

  const fallbackMeta: UserAssetMeta = meta ?? {
    tags: [],
    note: null,
    target_buy_price: null,
    target_sell_price: null,
    alert_rules: [],
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/35 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label="观测锚点与提醒设定"
        style={{
          transitionDuration: "var(--duration-panel)",
          transitionTimingFunction: "var(--ease-out-expo)",
          boxShadow: "var(--shadow-floating)",
        }}
        className="relative z-10 h-full w-full max-w-md border-l border-[var(--hairline)] bg-[var(--surface-elevated)]"
      >
        <DrawerBody
          key={asset.asset_id}
          asset={asset}
          quote={quote}
          initialMeta={fallbackMeta}
          onClose={onClose}
          onSave={onSave}
        />
      </aside>
    </div>
  );
}
