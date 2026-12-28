"use client";

import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { TopLoadingBar } from "@/components/ui/loading-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { FinancialMetricPointDTO } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import { formatMultiple, formatRatioPct, formatReportPeriodLabel, toFiniteNum } from "../format";
import type { METRIC_GLOSSARY } from "../glossary";
import { buildDupontInsight, buildSankeyInsight, extractExtraNum } from "../insights";
import {
  buildExpenseTrendOption,
  buildReturnTrendOption,
  buildSankeyOption,
} from "./financial-profit-options";
import { InsightBanner, MetricHelpTip, ObjectiveKpiTile } from "./financial-ui-primitives";

interface FinancialProfitSectionProps {
  items: FinancialMetricPointDTO[];
  activePoint: FinancialMetricPointDTO | null;
  reportTemplate: string;
  isRefreshing?: boolean;
}

function MiniSparkline({ values, stroke }: { values: (number | null)[]; stroke: string }) {
  const valid = values.filter((v): v is number => v !== null);
  if (valid.length < 2) {
    return <span className="text-[10px] text-[var(--text-muted)]">样本不足</span>;
  }
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = max - min || 1;
  const pts = valid
    .map((v, idx) => {
      const x = (idx / (valid.length - 1)) * 78;
      const y = 22 - ((v - min) / span) * 18 - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 78 22" className="h-5 w-20 overflow-visible">
      <polyline fill="none" stroke={stroke} strokeWidth={1.7} strokeLinecap="round" points={pts} />
    </svg>
  );
}

function calcDelta(
  curr: number | null,
  prev: number | null,
  unit: "pct" | "x",
): { text: string; dir: "up" | "down" | "flat" } | null {
  if (curr === null || prev === null) return null;
  const diff = curr - prev;
  if (Math.abs(diff) < 1e-6) return { text: "持平", dir: "flat" };
  const sign = diff > 0 ? "+" : "";
  return {
    dir: diff > 0 ? "up" : "down",
    text:
      unit === "pct"
        ? `较上期 ${sign}${(diff * 100).toFixed(2)}pct`
        : `较上期 ${sign}${diff.toFixed(2)}x`,
  };
}

/**
 * 维度 ① 盈利能力与回报：桑基流向 + 严格闭合杜邦三因子 + 回报率 / 四费率趋势。
 */
export function FinancialProfitSection({
  items,
  activePoint,
  reportTemplate,
  isRefreshing = false,
}: FinancialProfitSectionProps) {
  const chartTheme = useChartTheme();
  const [sankeyUnit, setSankeyUnit] = useState<"amount" | "ratio">("ratio");
  const [rightTab, setRightTab] = useState<"dupont" | "returns" | "expenses">("dupont");
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);

  const sankeyInsight = useMemo(() => buildSankeyInsight(activePoint), [activePoint]);
  const dupontInsight = useMemo(() => buildDupontInsight(items, activePoint), [activePoint, items]);
  const sankeyOption = useMemo(
    () => buildSankeyOption(activePoint, sankeyUnit, chartTheme),
    [activePoint, chartTheme, sankeyUnit],
  );
  const returnOption = useMemo(
    () => buildReturnTrendOption(items.slice(-8), isFinancial, chartTheme),
    [chartTheme, isFinancial, items],
  );
  const expenseOption = useMemo(
    () => buildExpenseTrendOption(items.slice(-8), chartTheme),
    [chartTheme, items],
  );

  const activeIdx = items.findIndex((p) => p.report_date === activePoint?.report_date);
  const prevPt = activeIdx > 0 ? items[activeIdx - 1] : null;
  const recent5 = items.slice(-5);
  const pnm = extractExtraNum(activePoint, "parent_net_margin");
  const dedMargin = extractExtraNum(activePoint, "deducted_net_margin");
  const roa = extractExtraNum(activePoint, "roa");
  const periodExp = extractExtraNum(activePoint, "period_expense_ratio");

  const effectiveTab = isFinancial && rightTab === "expenses" ? "dupont" : rightTab;
  const tabOptions = [
    { value: "dupont" as const, label: "杜邦闭合" },
    { value: "returns" as const, label: "回报率曲线" },
    ...(!isFinancial ? [{ value: "expenses" as const, label: "四费率" }] : []),
  ];

  return (
    <section
      id="fin-dim-profitability"
      className="surface-card relative scroll-mt-4 p-[var(--card-padding)]"
    >
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            ① 盈利能力与回报
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            展示收入留存路径、期间费用结构与严格代数闭合的杜邦 ROE 分解（
            {formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}）
          </p>
        </div>
      </div>

      {/* 顶部客观指标带 */}
      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {!isFinancial ? (
          <ObjectiveKpiTile
            label="毛利率"
            metricKey="gross_margin"
            value={formatRatioPct(activePoint?.gross_margin)}
          />
        ) : null}
        <ObjectiveKpiTile
          label="归母净利率"
          metricKey="parent_net_margin"
          value={pnm !== null ? formatRatioPct(pnm) : "—"}
        />
        <ObjectiveKpiTile
          label="扣非净利率"
          value={dedMargin !== null ? formatRatioPct(dedMargin) : "—"}
        />
        <ObjectiveKpiTile
          label="归母 ROE"
          metricKey="roe"
          value={formatRatioPct(activePoint?.roe)}
        />
        {!isFinancial ? (
          <ObjectiveKpiTile
            label="ROIC"
            metricKey="roic"
            value={formatRatioPct(activePoint?.roic)}
          />
        ) : null}
        <ObjectiveKpiTile
          label="ROA"
          metricKey="roa"
          value={roa !== null ? formatRatioPct(roa) : "—"}
        />
        {!isFinancial ? (
          <ObjectiveKpiTile
            label="期间费用率"
            metricKey="period_expense_ratio"
            value={periodExp !== null ? formatRatioPct(periodExp) : "—"}
          />
        ) : (
          <ObjectiveKpiTile
            label="合并净利率"
            metricKey="net_margin"
            value={formatRatioPct(activePoint?.net_margin)}
          />
        )}
      </div>

      {/* 双栏主体：左桑基 + 右杜邦/回报/四费 */}
      <div className="grid gap-[var(--grid-gap)] lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/20 p-3 lg:col-span-6">
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                利润流向桑基图
              </span>
              <SegmentedControl
                size="sm"
                value={sankeyUnit}
                onChange={setSankeyUnit}
                options={[
                  { value: "ratio", label: "占营收 %" },
                  { value: "amount", label: "金额" },
                ]}
              />
            </div>
            {!activePoint?.sankey?.links?.length ? (
              <div className="flex h-[320px] items-center justify-center text-xs text-[var(--text-muted)]">
                当期明细科目不足以绘制桑基流向图
              </div>
            ) : (
              <div className="h-[320px] w-full">
                <EChartsCanvas option={sankeyOption} />
              </div>
            )}
          </div>
          <InsightBanner insight={sankeyInsight} className="mt-2" />
        </div>

        <div className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/20 p-3 lg:col-span-6">
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {effectiveTab === "dupont"
                  ? "杜邦三因子严格闭合拆解"
                  : effectiveTab === "returns"
                    ? "盈利与回报率趋势"
                    : "期间四费率演变"}
              </span>
              <SegmentedControl
                size="sm"
                value={effectiveTab}
                onChange={setRightTab}
                options={tabOptions}
              />
            </div>

            {effectiveTab === "dupont" ? (
              <div className="flex h-[320px] flex-col justify-center gap-3">
                <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    归母净资产收益率（ROE）
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="num-tabular text-[28px] leading-[1.05] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                      {formatRatioPct(activePoint?.roe)}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      = 归母净利率 × 总资产周转率 × 权益乘数
                    </span>
                  </div>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <DupontBox
                    label="归母净利率"
                    metricKey="parent_net_margin"
                    value={pnm !== null ? formatRatioPct(pnm) : "—"}
                    delta={calcDelta(pnm, extractExtraNum(prevPt, "parent_net_margin"), "pct")}
                    trend={recent5.map((p) => extractExtraNum(p, "parent_net_margin"))}
                    stroke={chartTheme.seriesColors[1] ?? "#0891b2"}
                  />
                  <DupontBox
                    label="总资产周转率"
                    metricKey="asset_turnover"
                    value={formatMultiple(activePoint?.asset_turnover, " 次")}
                    delta={calcDelta(
                      toFiniteNum(activePoint?.asset_turnover),
                      toFiniteNum(prevPt?.asset_turnover),
                      "x",
                    )}
                    trend={recent5.map((p) => toFiniteNum(p.asset_turnover))}
                    stroke={chartTheme.seriesColors[0] ?? "#2563eb"}
                  />
                  <DupontBox
                    label="权益乘数"
                    metricKey="equity_multiplier"
                    value={formatMultiple(activePoint?.equity_multiplier)}
                    delta={calcDelta(
                      toFiniteNum(activePoint?.equity_multiplier),
                      toFiniteNum(prevPt?.equity_multiplier),
                      "x",
                    )}
                    trend={recent5.map((p) => toFiniteNum(p.equity_multiplier))}
                    stroke={chartTheme.seriesColors[2] ?? "#d97706"}
                  />
                </div>
              </div>
            ) : (
              <div className="h-[320px] w-full">
                <EChartsCanvas option={effectiveTab === "returns" ? returnOption : expenseOption} />
              </div>
            )}
          </div>
          <InsightBanner insight={dupontInsight} className="mt-2" />
        </div>
      </div>
    </section>
  );
}

function DupontBox({
  label,
  metricKey,
  value,
  delta,
  trend,
  stroke,
}: {
  label: string;
  metricKey: keyof typeof METRIC_GLOSSARY;
  value: string;
  delta: { text: string; dir: "up" | "down" | "flat" } | null;
  trend: (number | null)[];
  stroke: string;
}) {
  return (
    <div className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface)] p-3">
      <div className="flex items-center text-xs font-medium text-[var(--text-secondary)]">
        <span>{label}</span>
        <MetricHelpTip metricKey={metricKey} />
      </div>
      <div className="my-2">
        <div className="num-tabular text-lg font-semibold text-[var(--text-primary)]">{value}</div>
        {delta ? (
          <div
            className={cn(
              "num-tabular text-[10px]",
              delta.dir === "up"
                ? "text-[var(--up)]"
                : delta.dir === "down"
                  ? "text-[var(--down)]"
                  : "text-[var(--text-muted)]",
            )}
          >
            {delta.text}
          </div>
        ) : null}
      </div>
      <MiniSparkline values={trend} stroke={stroke} />
    </div>
  );
}
