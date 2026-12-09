"use client";

import { BellRing, X } from "lucide-react";

import { cn } from "@/lib/utils";

import { formatAssetPrice, formatDecimal, formatPercentile, formatSignedPct } from "../../format";
import { DEMO_METRIC_CATALOG, type AssetType, type WatchlistRow } from "../../mock-data";

export interface AlertPopoverState {
  assetId: string;
  top: number;
  left: number;
}

function formatAlertMetricValue(metric: string, raw: string, assetType: AssetType): string {
  if (raw === "-") return "--";
  if (metric === "close") return formatAssetPrice(raw, assetType);
  if (metric === "pe_ttm" || metric === "pb" || metric === "ps_ttm") {
    return `${formatDecimal(raw, 2)}x`;
  }
  const catalogItem = DEMO_METRIC_CATALOG.find((m) => m.id === metric);
  if (
    catalogItem?.value_type === "PERCENT" ||
    metric === "change_pct" ||
    metric === "dividend_yield"
  ) {
    if (metric.includes("_pct_") || metric === "pos_52w") {
      return formatPercentile(raw, 1);
    }
    return formatSignedPct(raw);
  }
  return formatDecimal(raw, 2);
}

function getAlertSourceLabel(source: "TARGET_BUY" | "TARGET_SELL" | "RULE"): string {
  switch (source) {
    case "TARGET_BUY":
      return "目标买价";
    case "TARGET_SELL":
      return "目标止盈";
    case "RULE":
      return "自定义规则";
  }
}

interface TriggeredAlertsPopoverProps {
  popover: AlertPopoverState;
  targetRow: WatchlistRow;
  onClose: () => void;
  onEditMeta: (assetId: string) => void;
  onViewDetail: (assetId: string) => void;
}

/**
 * 标的栏铃铛触发提醒详情浮卡（列出该标的当前全部命中规则与快捷跳转操作）。
 */
export function TriggeredAlertsPopover({
  popover,
  targetRow,
  onClose,
  onEditMeta,
  onViewDetail,
}: TriggeredAlertsPopoverProps) {
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label={`${targetRow.asset.name} 触发提醒详情`}
        style={{
          top: `${popover.top}px`,
          left: `${popover.left}px`,
          boxShadow: "var(--shadow-floating)",
        }}
        className="fixed z-50 w-[340px] rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-4 text-xs"
      >
        <div className="flex items-start justify-between gap-2 border-b border-[var(--hairline)] pb-2.5">
          <div>
            <div className="flex items-center gap-1.5">
              <BellRing className="h-3.5 w-3.5 text-amber-500" />
              <span className="font-semibold text-[var(--text-primary)]">
                {targetRow.asset.name}
              </span>
              <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                {targetRow.asset.symbol}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              当前共命中 {targetRow.triggered_alerts.length} 条观测提醒
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            aria-label="关闭提醒卡片"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-3 max-h-60 space-y-2 overflow-y-auto pr-0.5">
          {targetRow.triggered_alerts.map((alert, idx) => {
            const metricName =
              DEMO_METRIC_CATALOG.find((m) => m.id === alert.metric)?.name ??
              (alert.metric === "close" ? "最新价" : alert.metric);
            const isUnknown = alert.status === "UNKNOWN_METRIC";
            return (
              <div
                key={`${alert.source}_${alert.metric}_${idx}`}
                className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/60 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                    {getAlertSourceLabel(alert.source)} · {metricName}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                      isUnknown
                        ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                        : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
                    )}
                  >
                    {isUnknown ? "指标异常" : "已触发"}
                  </span>
                </div>
                <div className="mt-1.5 font-medium text-[var(--text-primary)]">{alert.label}</div>
                <div className="num-tabular mt-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>
                    现值{" "}
                    <strong className="text-[var(--text-primary)]">
                      {formatAlertMetricValue(
                        alert.metric,
                        alert.actual,
                        targetRow.asset.asset_type,
                      )}
                    </strong>
                  </span>
                  <span>
                    阈值{" "}
                    <strong className="text-[var(--text-primary)]">
                      {formatAlertMetricValue(
                        alert.metric,
                        alert.threshold,
                        targetRow.asset.asset_type,
                      )}
                    </strong>
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--hairline)] pt-2.5">
          <button
            type="button"
            onClick={() => onEditMeta(targetRow.asset.asset_id)}
            className="rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            编辑提醒设定
          </button>
          <button
            type="button"
            onClick={() => onViewDetail(targetRow.asset.asset_id)}
            className="rounded-lg bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-[var(--accent-foreground)]"
          >
            查看详细页
          </button>
        </div>
      </div>
    </>
  );
}
