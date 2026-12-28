"use client";

import type { FinancialMetricPointDTO } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { formatCnAmount, formatMultiple, formatRatioPct, toFiniteNum } from "../format";
import { extractExtraNum } from "../insights";
import { ObjectiveKpiTile } from "./financial-ui-primitives";

/**
 * 偿债安全垫横向对比进度条（由 financial-balance-card.tsx 拆分）。
 */
export function SafetyGaugeBar({
  title,
  leftLabel,
  rightLabel,
  ratioText,
  danger,
  fillPct,
}: {
  title: string;
  leftLabel: string;
  rightLabel: string;
  ratioText: string;
  danger: boolean;
  fillPct: number;
}) {
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--text-secondary)]">{title}</span>
        <span
          className={cn(
            "num-tabular font-semibold",
            danger ? "text-rose-500" : "text-emerald-600 dark:text-emerald-400",
          )}
        >
          {ratioText}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-amber-500/30">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            danger ? "bg-rose-500" : "bg-emerald-500",
          )}
          style={{ width: `${Math.max(6, Math.min(100, fillPct)).toFixed(1)}%` }}
        />
      </div>
      <div className="num-tabular flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span>{leftLabel}</span>
        <span>{rightLabel}</span>
      </div>
    </div>
  );
}

/**
 * 维度 ④ 顶部客观偿债与杠杆指标条（一般工商 5 项 / 金融模板自适应 4 项）。
 */
export function BalanceSolvencyStrip({
  activePoint,
  reportTemplate,
}: {
  activePoint: FinancialMetricPointDTO | null;
  reportTemplate: string;
}) {
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);
  const bal = activePoint?.balance_structure;
  const quickRatio = extractExtraNum(activePoint, "quick_ratio");
  const cashToSt = toFiniteNum(bal?.cash_to_short_debt);
  const netCash = extractExtraNum(activePoint, "net_cash");
  const ibRatio = extractExtraNum(activePoint, "interest_bearing_debt_ratio");
  const ldr = extractExtraNum(activePoint, "loan_to_deposit_ratio");

  if (isFinancial) {
    return (
      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <ObjectiveKpiTile label="总资产" value={formatCnAmount(bal?.total_assets, 1)} />
        <ObjectiveKpiTile
          label="资产负债率"
          metricKey="debt_to_asset"
          value={formatRatioPct(activePoint?.debt_to_asset, { decimals: 1 })}
        />
        <ObjectiveKpiTile
          label="商誉 / 净资产"
          metricKey="goodwill_to_equity"
          value={formatRatioPct(activePoint?.goodwill_to_equity, { decimals: 2 })}
        />
        <ObjectiveKpiTile
          label="存贷比"
          metricKey="loan_to_deposit"
          value={ldr !== null ? formatRatioPct(ldr, { decimals: 1 }) : "—"}
        />
      </div>
    );
  }

  return (
    <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <ObjectiveKpiTile
        label="流动比率"
        metricKey="current_ratio"
        value={formatMultiple(activePoint?.current_ratio)}
        sub={
          ibRatio !== null ? `有息负债率 ${formatRatioPct(ibRatio, { decimals: 1 })}` : undefined
        }
      />
      <ObjectiveKpiTile
        label="速动比率"
        metricKey="quick_ratio"
        value={quickRatio !== null ? formatMultiple(quickRatio) : "—"}
      />
      <ObjectiveKpiTile
        label="现金短债比"
        metricKey="cash_to_short_debt"
        value={cashToSt !== null ? formatMultiple(cashToSt) : "无短债"}
      />
      <ObjectiveKpiTile
        label="净现金 / 净有息债"
        metricKey="net_cash"
        value={netCash !== null ? formatCnAmount(netCash, 1) : "—"}
        sub={netCash !== null ? (netCash >= 0 ? "净现金头寸" : "净有息债头寸") : undefined}
      />
      <ObjectiveKpiTile
        label="商誉 / 净资产"
        metricKey="goodwill_to_equity"
        value={formatRatioPct(activePoint?.goodwill_to_equity, { decimals: 2 })}
      />
    </div>
  );
}
