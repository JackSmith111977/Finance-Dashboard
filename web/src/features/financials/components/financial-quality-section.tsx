"use client";

import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { TopLoadingBar } from "@/components/ui/loading-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { FinancialMetricPointDTO } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";

import { formatCnAmount, formatRatioPct, formatReportPeriodLabel, toFiniteNum } from "../format";
import { buildCashflowInsight, extractExtraNum } from "../insights";
import {
  buildCashflowAmountOption,
  buildCashQualityRatioOption,
} from "./financial-quality-options";
import { InsightBanner, ObjectiveKpiTile } from "./financial-ui-primitives";

interface FinancialQualitySectionProps {
  items: FinancialMetricPointDTO[];
  activePoint: FinancialMetricPointDTO | null;
  reportTemplate: string;
  isRefreshing?: boolean;
}

function signBadge(val: number | null): string {
  if (val === null) return "—";
  return val > 0 ? "+" : val < 0 ? "−" : "0";
}

/**
 * 维度 ③ 现金流与盈利质量：三活动画像、OCF/FCF/CapEx、收现比与 Sloan 应计比率。
 */
export function FinancialQualitySection({
  items,
  activePoint,
  reportTemplate,
  isRefreshing = false,
}: FinancialQualitySectionProps) {
  const chartTheme = useChartTheme();
  const [chartTab, setChartTab] = useState<"amount" | "ratio">("amount");
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);
  const recent8 = useMemo(() => items.slice(-8), [items]);

  const insight = useMemo(
    () => buildCashflowInsight(activePoint, reportTemplate),
    [activePoint, reportTemplate],
  );
  const amountOption = useMemo(
    () => buildCashflowAmountOption(recent8, isFinancial, chartTheme),
    [chartTheme, isFinancial, recent8],
  );
  const ratioOption = useMemo(
    () => buildCashQualityRatioOption(recent8, chartTheme),
    [chartTheme, recent8],
  );

  const ocf = toFiniteNum(activePoint?.operating_cash_flow);
  const invCf = extractExtraNum(activePoint, "investing_cash_flow");
  const finCf = extractExtraNum(activePoint, "financing_cash_flow");
  const ocfRatio = toFiniteNum(activePoint?.ocf_to_net_profit);
  const cashToRev = extractExtraNum(activePoint, "cash_to_revenue");
  const sloan = extractExtraNum(activePoint, "sloan_accrual_ratio");
  const capexToOcf = extractExtraNum(activePoint, "capex_to_ocf");
  const cfProfile = `${signBadge(ocf)} / ${signBadge(invCf)} / ${signBadge(finCf)}`;

  const effectiveTab = isFinancial ? "amount" : chartTab;

  return (
    <section
      id="fin-dim-cashflow"
      className="surface-card relative scroll-mt-4 p-[var(--card-padding)]"
    >
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            ③ 现金流与盈利质量
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            客观检验账面利润与经营现金回款的一致性及资本开支强度（
            {formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}）
          </p>
        </div>
        {!isFinancial ? (
          <SegmentedControl
            size="sm"
            value={effectiveTab}
            onChange={setChartTab}
            options={[
              { value: "amount", label: "现金规模" },
              { value: "ratio", label: "转化与应计" },
            ]}
          />
        ) : null}
      </div>

      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <ObjectiveKpiTile
          label="经营现金流 OCF"
          value={formatCnAmount(activePoint?.operating_cash_flow, 1)}
          sub={`三活动 ${cfProfile}`}
        />
        {!isFinancial ? (
          <ObjectiveKpiTile
            label="自由现金流 FCF"
            metricKey="fcf"
            value={formatCnAmount(activePoint?.free_cash_flow, 1)}
          />
        ) : (
          <ObjectiveKpiTile label="投资现金流" value={formatCnAmount(invCf, 1)} />
        )}
        <ObjectiveKpiTile
          label="净现比"
          metricKey="ocf_ratio"
          value={ocfRatio !== null ? `${ocfRatio.toFixed(2)}x` : "—"}
        />
        {!isFinancial ? (
          <ObjectiveKpiTile
            label="收现比"
            metricKey="cash_to_revenue"
            value={cashToRev !== null ? `${cashToRev.toFixed(2)}x` : "—"}
          />
        ) : (
          <ObjectiveKpiTile label="筹资现金流" value={formatCnAmount(finCf, 1)} />
        )}
        <ObjectiveKpiTile
          label="Sloan 应计比率"
          metricKey="sloan_accrual"
          value={sloan !== null ? formatRatioPct(sloan, { signed: true, decimals: 2 }) : "—"}
        />
        <ObjectiveKpiTile
          label="CapEx / OCF"
          value={capexToOcf !== null ? formatRatioPct(capexToOcf, { decimals: 1 }) : "—"}
          sub={
            isFinancial ? null : `投 ${formatCnAmount(invCf, 0)} · 筹 ${formatCnAmount(finCf, 0)}`
          }
        />
      </div>

      <div className="h-64 w-full">
        <EChartsCanvas option={effectiveTab === "amount" ? amountOption : ratioOption} />
      </div>

      <InsightBanner insight={insight} className="mt-3" />
    </section>
  );
}
