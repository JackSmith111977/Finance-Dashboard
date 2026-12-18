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
import { buildQualityDupontInsight } from "../insights";
import { buildQualityLeftOption, buildQualityMarginOption } from "./financial-quality-options";
import { InsightBanner, MetricHelpTip } from "./financial-ui-primitives";

interface FinancialQualitySectionProps {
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
  const w = 80;
  const h = 24;
  const pts = valid
    .map((v, idx) => {
      const x = (idx / (valid.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-6 w-20 overflow-visible">
      <polyline fill="none" stroke={stroke} strokeWidth={1.8} strokeLinecap="round" points={pts} />
    </svg>
  );
}

/**
 * 盈利质量与杜邦拆解双栏（含 ECharts 参考基准线、指标口径气泡与归因结论条）。
 */
export function FinancialQualitySection({
  items,
  activePoint,
  reportTemplate,
  isRefreshing = false,
}: FinancialQualitySectionProps) {
  const chartTheme = useChartTheme();
  const [rightTab, setRightTab] = useState<"dupont" | "margins">("dupont");
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);

  const insights = useMemo(
    () => buildQualityDupontInsight(items, activePoint, reportTemplate),
    [activePoint, items, reportTemplate],
  );
  const leftOption = useMemo(
    () => buildQualityLeftOption(items, isFinancial, chartTheme),
    [chartTheme, isFinancial, items],
  );
  const marginOption = useMemo(
    () => buildQualityMarginOption(items, isFinancial, chartTheme),
    [chartTheme, isFinancial, items],
  );

  const recent5 = items.slice(-5);
  const activeIdx = items.findIndex((p) => p.report_date === activePoint?.report_date);
  const prevPoint = activeIdx > 0 ? items[activeIdx - 1] : null;

  return (
    <section className="grid gap-[var(--grid-gap)] lg:grid-cols-12">
      {/* 左栏 */}
      <div className="surface-card relative flex flex-col justify-between p-[var(--card-padding)] lg:col-span-6">
        <TopLoadingBar active={isRefreshing} />
        <div>
          <div className="mb-3">
            <h3 className="flex items-center text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              <span>{isFinancial ? "核心盈利与成本效率趋势" : "盈利含金量与自由现金流"}</span>
              <MetricHelpTip metricKey={isFinancial ? "roe" : "fcf"} />
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {isFinancial
                ? "监测银行 ROE、净利率与成本收入比长期剪刀差"
                : "对比归母净利润、经营现金流与自由现金流 FCF（OCF - CapEx）"}
            </p>
          </div>
          <div className="h-60 w-full">
            <EChartsCanvas option={leftOption} />
          </div>
        </div>
        <InsightBanner insight={insights.quality} className="mt-3" />
      </div>

      {/* 右栏：杜邦 ROE 拆解 ↔ 盈利能力趋势 */}
      <div className="surface-card relative flex flex-col justify-between p-[var(--card-padding)] lg:col-span-6">
        <TopLoadingBar active={isRefreshing} />
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                <span>{rightTab === "dupont" ? "杜邦 ROE 三因子拆解" : "盈利回报率演变"}</span>
                <MetricHelpTip metricKey={rightTab === "dupont" ? "roe" : "roic"} />
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}{" "}
                驱动力透视
              </p>
            </div>
            <SegmentedControl
              size="sm"
              value={rightTab}
              onChange={setRightTab}
              options={[
                { value: "dupont", label: "杜邦拆解" },
                { value: "margins", label: "利润率曲线" },
              ]}
            />
          </div>

          {rightTab === "dupont" ? (
            <div className="flex h-60 flex-col justify-between gap-3">
              <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/50 px-4 py-3">
                <div className="text-xs text-[var(--text-muted)]">加权净资产收益率（ROE）</div>
                <div className="mt-1 flex items-baseline justify-between gap-3">
                  <span className="num-tabular text-[28px] leading-[1.05] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                    {formatRatioPct(activePoint?.roe)}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    = 净利率 × 总资产周转率 × 权益乘数
                  </span>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                <DupontFactorBox
                  label="销售净利率"
                  metricKey="net_margin"
                  sub="赚钱效率"
                  value={formatRatioPct(activePoint?.net_margin)}
                  delta={calcDeltaText(activePoint?.net_margin, prevPoint?.net_margin, "pct")}
                  trend={recent5.map((p) => toFiniteNum(p.net_margin))}
                  stroke={chartTheme.seriesColors[1] ?? "#0891b2"}
                />
                <DupontFactorBox
                  label="总资产周转率"
                  metricKey="asset_turnover"
                  sub="运营周转"
                  value={formatMultiple(activePoint?.asset_turnover, " 次")}
                  delta={calcDeltaText(activePoint?.asset_turnover, prevPoint?.asset_turnover, "x")}
                  trend={recent5.map((p) => toFiniteNum(p.asset_turnover))}
                  stroke={chartTheme.seriesColors[0] ?? "#2563eb"}
                />
                <DupontFactorBox
                  label="权益乘数"
                  metricKey="equity_multiplier"
                  sub={isFinancial ? "银行高杠杆属性" : "财务杠杆"}
                  value={formatMultiple(activePoint?.equity_multiplier)}
                  delta={calcDeltaText(
                    activePoint?.equity_multiplier,
                    prevPoint?.equity_multiplier,
                    "x",
                  )}
                  trend={recent5.map((p) => toFiniteNum(p.equity_multiplier))}
                  stroke={chartTheme.seriesColors[2] ?? "#d97706"}
                />
              </div>
            </div>
          ) : (
            <div className="h-60 w-full">
              <EChartsCanvas option={marginOption} />
            </div>
          )}
        </div>
        <InsightBanner insight={insights.dupont} className="mt-3" />
      </div>
    </section>
  );
}

function calcDeltaText(
  currRaw: string | null | undefined,
  prevRaw: string | null | undefined,
  unit: "pct" | "x",
): { text: string; dir: "up" | "down" | "flat" } | null {
  const c = toFiniteNum(currRaw);
  const p = toFiniteNum(prevRaw);
  if (c === null || p === null) return null;
  const diff = c - p;
  if (Math.abs(diff) < 1e-6) return { text: "持平", dir: "flat" };
  const dir = diff > 0 ? "up" : "down";
  const sign = diff > 0 ? "+" : "";
  const formatted =
    unit === "pct" ? `${sign}${(diff * 100).toFixed(2)}pct` : `${sign}${diff.toFixed(2)}x`;
  return { text: `较上期 ${formatted}`, dir };
}

function DupontFactorBox({
  label,
  metricKey,
  sub,
  value,
  delta,
  trend,
  stroke,
}: {
  label: string;
  metricKey: keyof typeof METRIC_GLOSSARY;
  sub: string;
  value: string;
  delta: { text: string; dir: "up" | "down" | "flat" } | null;
  trend: (number | null)[];
  stroke: string;
}) {
  return (
    <div className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/35 p-3">
      <div>
        <div className="flex items-center text-xs font-medium text-[var(--text-secondary)]">
          <span>{label}</span>
          <MetricHelpTip metricKey={metricKey} />
        </div>
        <div className="text-[10px] text-[var(--text-muted)]">{sub}</div>
      </div>
      <div className="my-1.5">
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
