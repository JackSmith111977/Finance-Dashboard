import type { EChartsCoreOption } from "echarts";

import type { FinancialMetricPointDTO } from "@/lib/api/client";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import { formatReportPeriodLabel, toFiniteNum } from "../format";
import { extractExtraNum } from "../insights";

/**
 * 构建一般工商周转天数（DIO / DSO / DPO / CCC）多期演变 Option。
 */
export function buildCycleDaysOption(
  items: FinancialMetricPointDTO[],
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const labels = items.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const c = chartTheme.seriesColors;

  return {
    backgroundColor: chartTheme.backgroundColor,
    tooltip: {
      trigger: "axis",
      backgroundColor: chartTheme.tooltipBackground,
      borderColor: chartTheme.tooltipBorderColor,
      textStyle: {
        color: chartTheme.textPrimary,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 12,
      },
      valueFormatter: (v: unknown) =>
        typeof v === "number" && Number.isFinite(v) ? `${v.toFixed(1)} 天` : "—",
    },
    legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
    grid: { left: 48, right: 16, top: 36, bottom: 26 },
    xAxis: {
      type: "category",
      data: labels,
      axisLine: { lineStyle: { color: chartTheme.axisLineColor } },
      axisLabel: { color: chartTheme.textMuted, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: chartTheme.splitLineColor, type: "dashed" } },
      axisLabel: {
        color: chartTheme.textMuted,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 11,
        formatter: "{value}天",
      },
    },
    series: [
      {
        name: "存货周转 DIO",
        type: "line",
        smooth: true,
        itemStyle: { color: c[2] ?? "#d97706" },
        data: items.map((p) => extractExtraNum(p, "inventory_turnover_days")),
      },
      {
        name: "应收周转 DSO",
        type: "line",
        smooth: true,
        itemStyle: { color: c[0] ?? "#2563eb" },
        data: items.map((p) => extractExtraNum(p, "receivable_turnover_days")),
      },
      {
        name: "应付周转 DPO",
        type: "line",
        smooth: true,
        itemStyle: { color: c[1] ?? "#0891b2" },
        data: items.map((p) => extractExtraNum(p, "payable_turnover_days")),
      },
      {
        name: "现金周期 CCC",
        type: "bar",
        barMaxWidth: 16,
        itemStyle: { color: c[3] ?? "#7c3aed", opacity: 0.55, borderRadius: [2, 2, 0, 0] },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: chartTheme.textMuted, type: "dashed", width: 1 },
          label: { show: false },
          data: [{ yAxis: 0 }],
        },
        data: items.map((p) => extractExtraNum(p, "cash_conversion_cycle")),
      },
    ],
  };
}

/**
 * 构建应收 / 存货 / 营收同比增速对照图（核验扩张是否伴随压货或赊销）。
 */
export function buildWorkingCapGrowthOption(
  items: FinancialMetricPointDTO[],
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const labels = items.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const c = chartTheme.seriesColors;

  return {
    backgroundColor: chartTheme.backgroundColor,
    tooltip: {
      trigger: "axis",
      backgroundColor: chartTheme.tooltipBackground,
      borderColor: chartTheme.tooltipBorderColor,
      textStyle: {
        color: chartTheme.textPrimary,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 12,
      },
      valueFormatter: (v: unknown) =>
        typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : "—",
    },
    legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
    grid: { left: 48, right: 16, top: 36, bottom: 26 },
    xAxis: {
      type: "category",
      data: labels,
      axisLine: { lineStyle: { color: chartTheme.axisLineColor } },
      axisLabel: { color: chartTheme.textMuted, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: chartTheme.splitLineColor, type: "dashed" } },
      axisLabel: {
        color: chartTheme.textMuted,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 11,
        formatter: (v: number) => `${(v * 100).toFixed(0)}%`,
      },
    },
    series: [
      {
        name: "营收同比",
        type: "line",
        smooth: true,
        lineStyle: { width: 2.2 },
        itemStyle: { color: c[0] ?? "#2563eb" },
        data: items.map((p) => toFiniteNum(p.revenue_yoy)),
      },
      {
        name: "应收账款同比",
        type: "bar",
        barMaxWidth: 16,
        itemStyle: { color: c[2] ?? "#d97706", opacity: 0.75, borderRadius: [2, 2, 0, 0] },
        data: items.map((p) => extractExtraNum(p, "receivable_yoy")),
      },
      {
        name: "存货同比",
        type: "bar",
        barMaxWidth: 16,
        itemStyle: { color: c[1] ?? "#0891b2", opacity: 0.75, borderRadius: [2, 2, 0, 0] },
        data: items.map((p) => extractExtraNum(p, "inventory_yoy")),
      },
    ],
  };
}

/**
 * 构建金融模板运营效率与收入结构演变图 Option。
 */
export function buildFinancialEfficiencyOption(
  items: FinancialMetricPointDTO[],
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const labels = items.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const c = chartTheme.seriesColors;

  return {
    backgroundColor: chartTheme.backgroundColor,
    tooltip: {
      trigger: "axis",
      backgroundColor: chartTheme.tooltipBackground,
      borderColor: chartTheme.tooltipBorderColor,
      textStyle: {
        color: chartTheme.textPrimary,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 12,
      },
      valueFormatter: (v: unknown) =>
        typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—",
    },
    legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
    grid: { left: 48, right: 16, top: 36, bottom: 26 },
    xAxis: {
      type: "category",
      data: labels,
      axisLine: { lineStyle: { color: chartTheme.axisLineColor } },
      axisLabel: { color: chartTheme.textMuted, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: chartTheme.splitLineColor, type: "dashed" } },
      axisLabel: {
        color: chartTheme.textMuted,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 11,
        formatter: (v: number) => `${(v * 100).toFixed(0)}%`,
      },
    },
    series: [
      {
        name: "利息净收入占比",
        type: "line",
        smooth: true,
        itemStyle: { color: c[0] ?? "#2563eb" },
        data: items.map((p) => extractExtraNum(p, "net_interest_income_ratio")),
      },
      {
        name: "非息收入占比",
        type: "line",
        smooth: true,
        itemStyle: { color: c[1] ?? "#0891b2" },
        data: items.map((p) => extractExtraNum(p, "non_interest_income_ratio")),
      },
      {
        name: "成本收入比",
        type: "line",
        smooth: true,
        itemStyle: { color: c[2] ?? "#d97706" },
        data: items.map((p) => extractExtraNum(p, "cost_to_income_ratio")),
      },
      {
        name: "存贷比",
        type: "line",
        smooth: true,
        lineStyle: { type: "dashed" },
        itemStyle: { color: c[3] ?? "#7c3aed" },
        data: items.map((p) => extractExtraNum(p, "loan_to_deposit_ratio")),
      },
    ],
  };
}
