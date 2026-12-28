"use client";

import { useMemo } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { TopLoadingBar } from "@/components/ui/loading-feedback";
import type { FinancialMetricPointDTO } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";

import { formatMultiple, formatRatioPct, formatReportPeriodLabel } from "../format";
import { buildEfficiencyInsight, extractExtraNum } from "../insights";
import {
  buildCycleDaysOption,
  buildFinancialEfficiencyOption,
  buildWorkingCapGrowthOption,
} from "./financial-efficiency-options";
import { InsightBanner, ObjectiveKpiTile } from "./financial-ui-primitives";

interface FinancialEfficiencySectionProps {
  items: FinancialMetricPointDTO[];
  activePoint: FinancialMetricPointDTO | null;
  reportTemplate: string;
  isRefreshing?: boolean;
}

/**
 * 维度 ⑤ 营运效率与产业链地位：一般工商（周转天数 / CCC / 合同负债 / 应收存货增速对照）与金融模板自适应。
 */
export function FinancialEfficiencySection({
  items,
  activePoint,
  reportTemplate,
  isRefreshing = false,
}: FinancialEfficiencySectionProps) {
  const chartTheme = useChartTheme();
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);
  const recent8 = useMemo(() => items.slice(-8), [items]);

  const insight = useMemo(
    () => buildEfficiencyInsight(activePoint, reportTemplate),
    [activePoint, reportTemplate],
  );
  const cycleOption = useMemo(
    () => buildCycleDaysOption(recent8, chartTheme),
    [chartTheme, recent8],
  );
  const growthCompOption = useMemo(
    () => buildWorkingCapGrowthOption(recent8, chartTheme),
    [chartTheme, recent8],
  );
  const finEffOption = useMemo(
    () => buildFinancialEfficiencyOption(recent8, chartTheme),
    [chartTheme, recent8],
  );

  const dio = extractExtraNum(activePoint, "inventory_turnover_days");
  const dso = extractExtraNum(activePoint, "receivable_turnover_days");
  const dpo = extractExtraNum(activePoint, "payable_turnover_days");
  const ccc = extractExtraNum(activePoint, "cash_conversion_cycle");
  const contractRatio = extractExtraNum(activePoint, "contract_liab_to_revenue");

  const nii = extractExtraNum(activePoint, "net_interest_income_ratio");
  const nonIi = extractExtraNum(activePoint, "non_interest_income_ratio");
  const cti = extractExtraNum(activePoint, "cost_to_income_ratio");
  const ldr = extractExtraNum(activePoint, "loan_to_deposit_ratio");

  return (
    <section
      id="fin-dim-efficiency"
      className="surface-card relative scroll-mt-4 p-[var(--card-padding)]"
    >
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-3">
        <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
          {isFinancial ? "⑤ 金融运营效率与收入结构" : "⑤ 营运效率与产业链地位"}
        </h3>
        <p className="text-xs text-[var(--text-muted)]">
          {isFinancial
            ? `展示息差收入结构、成本集约度与流动性配置（${formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}）`
            : `刻画存货/应收/应付周转节奏、现金转换周期 CCC 与上下游资金占用关系（${formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}）`}
        </p>
      </div>

      {isFinancial ? (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <ObjectiveKpiTile
              label="总资产周转率"
              metricKey="asset_turnover"
              value={formatMultiple(activePoint?.asset_turnover, " 次")}
            />
            <ObjectiveKpiTile
              label="利息净收入占比"
              value={nii !== null ? formatRatioPct(nii, { decimals: 1 }) : "—"}
            />
            <ObjectiveKpiTile
              label="非息收入占比"
              value={nonIi !== null ? formatRatioPct(nonIi, { decimals: 1 }) : "—"}
            />
            <ObjectiveKpiTile
              label={reportTemplate === "BANK" ? "成本收入比" : "管理费/营收"}
              value={cti !== null ? formatRatioPct(cti, { decimals: 1 }) : "—"}
              sub={ldr !== null ? `存贷比 ${formatRatioPct(ldr, { decimals: 1 })}` : null}
            />
          </div>
          <div className="h-64 w-full">
            <EChartsCanvas option={finEffOption} />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <ObjectiveKpiTile
              label="总资产周转率"
              metricKey="asset_turnover"
              value={formatMultiple(activePoint?.asset_turnover, " 次")}
            />
            <ObjectiveKpiTile
              label="存货周转 DIO"
              metricKey="dio"
              value={dio !== null ? `${dio.toFixed(1)} 天` : "—"}
            />
            <ObjectiveKpiTile
              label="应收周转 DSO"
              metricKey="dso"
              value={dso !== null ? `${dso.toFixed(1)} 天` : "—"}
            />
            <ObjectiveKpiTile
              label="应付周转 DPO"
              metricKey="dpo"
              value={dpo !== null ? `${dpo.toFixed(1)} 天` : "—"}
            />
            <ObjectiveKpiTile
              label="现金周期 CCC"
              metricKey="ccc"
              value={ccc !== null ? `${ccc.toFixed(1)} 天` : "—"}
              sub={ccc !== null ? (ccc < 0 ? "负营运资金占用" : "占用自有营运资金") : null}
            />
            <ObjectiveKpiTile
              label="合同负债 / 营收"
              metricKey="contract_liab_to_revenue"
              value={contractRatio !== null ? formatRatioPct(contractRatio, { decimals: 1 }) : "—"}
            />
          </div>

          <div className="grid gap-[var(--grid-gap)] lg:grid-cols-12">
            <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/20 p-3 lg:col-span-6">
              <div className="mb-1 text-xs font-semibold text-[var(--text-primary)]">
                周转天数与现金转换周期演变
              </div>
              <div className="h-60 w-full">
                <EChartsCanvas option={cycleOption} />
              </div>
            </div>
            <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/20 p-3 lg:col-span-6">
              <div className="mb-1 text-xs font-semibold text-[var(--text-primary)]">
                营收增速 vs 应收 / 存货增速对照
              </div>
              <div className="h-60 w-full">
                <EChartsCanvas option={growthCompOption} />
              </div>
            </div>
          </div>
        </div>
      )}

      <InsightBanner insight={insight} className="mt-3" />
    </section>
  );
}
