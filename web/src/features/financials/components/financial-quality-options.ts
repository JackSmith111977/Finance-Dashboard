import type { EChartsCoreOption } from "echarts";

import type { FinancialMetricPointDTO } from "@/lib/api/client";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import { formatCnAmount, formatReportPeriodLabel, toFiniteNum } from "../format";
import { extractExtraNum } from "../insights";

/**
 * 构建现金流绝对规模对比（归母净利 / OCF / CapEx / FCF）或金融效率趋势 Option。
 */
export function buildCashflowAmountOption(
  items: FinancialMetricPointDTO[],
  isFinancial: boolean,
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const labels = items.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const c = chartTheme.seriesColors;

  if (isFinancial) {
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
        valueFormatter: (v: unknown) => formatCnAmount(typeof v === "number" ? v : null),
      },
      legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
      grid: { left: 58, right: 20, top: 36, bottom: 26 },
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
          formatter: (v: number) => formatCnAmount(v, 0),
        },
      },
      series: [
        {
          name: "经营现金流 OCF",
          type: "bar",
          barMaxWidth: 20,
          itemStyle: { color: c[0] ?? "#2563eb", borderRadius: [3, 3, 0, 0] },
          data: items.map((p) => toFiniteNum(p.operating_cash_flow)),
        },
        {
          name: "投资现金流",
          type: "bar",
          barMaxWidth: 20,
          itemStyle: { color: c[2] ?? "#d97706", borderRadius: [3, 3, 0, 0] },
          data: items.map((p) => extractExtraNum(p, "investing_cash_flow")),
        },
        {
          name: "筹资现金流",
          type: "bar",
          barMaxWidth: 20,
          itemStyle: { color: c[3] ?? "#7c3aed", borderRadius: [3, 3, 0, 0] },
          data: items.map((p) => extractExtraNum(p, "financing_cash_flow")),
        },
      ],
    };
  }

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
      valueFormatter: (v: unknown) => formatCnAmount(typeof v === "number" ? v : null),
    },
    legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
    grid: { left: 58, right: 20, top: 36, bottom: 26 },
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
        formatter: (v: number) => formatCnAmount(v, 0),
      },
    },
    series: [
      {
        name: "归母净利润",
        type: "bar",
        barMaxWidth: 18,
        itemStyle: { color: c[0] ?? "#2563eb", borderRadius: [3, 3, 0, 0] },
        data: items.map((p) => toFiniteNum(p.parent_net_profit)),
      },
      {
        name: "经营现金流 OCF",
        type: "bar",
        barMaxWidth: 18,
        itemStyle: { color: c[1] ?? "#0891b2", borderRadius: [3, 3, 0, 0] },
        data: items.map((p) => toFiniteNum(p.operating_cash_flow)),
      },
      {
        name: "自由现金流 FCF",
        type: "line",
        smooth: true,
        symbolSize: 6,
        itemStyle: { color: c[3] ?? "#7c3aed" },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: chartTheme.textMuted, type: "dashed", width: 1 },
          label: { show: false },
          data: [{ yAxis: 0 }],
        },
        data: items.map((p) => toFiniteNum(p.free_cash_flow)),
      },
    ],
  };
}

/**
 * 构建现金转化与应计质量（净现比 / 收现比 / Sloan 应计比率）趋势图 Option。
 */
export function buildCashQualityRatioOption(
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
    },
    legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
    grid: { left: 48, right: 48, top: 36, bottom: 26 },
    xAxis: {
      type: "category",
      data: labels,
      axisLine: { lineStyle: { color: chartTheme.axisLineColor } },
      axisLabel: { color: chartTheme.textMuted, fontSize: 11 },
    },
    yAxis: [
      {
        type: "value",
        splitLine: { lineStyle: { color: chartTheme.splitLineColor, type: "dashed" } },
        axisLabel: {
          color: chartTheme.textMuted,
          fontFamily: chartTheme.monoFontFamily,
          fontSize: 11,
          formatter: (v: number) => `${v.toFixed(1)}x`,
        },
      },
      {
        type: "value",
        splitLine: { show: false },
        axisLabel: {
          color: chartTheme.textMuted,
          fontFamily: chartTheme.monoFontFamily,
          fontSize: 11,
          formatter: (v: number) => `${(v * 100).toFixed(0)}%`,
        },
      },
    ],
    series: [
      {
        name: "净现比 (OCF/净利)",
        type: "line",
        smooth: true,
        itemStyle: { color: c[0] ?? "#2563eb" },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: chartTheme.textMuted, type: "dashed", width: 1 },
          label: { formatter: "1.0x", color: chartTheme.textMuted, fontSize: 10 },
          data: [{ yAxis: 1.0 }],
        },
        tooltip: {
          valueFormatter: (v: unknown) =>
            typeof v === "number" && Number.isFinite(v) ? `${v.toFixed(2)}x` : "—",
        },
        data: items.map((p) => toFiniteNum(p.ocf_to_net_profit)),
      },
      {
        name: "收现比 (收现/营收)",
        type: "line",
        smooth: true,
        itemStyle: { color: c[1] ?? "#0891b2" },
        tooltip: {
          valueFormatter: (v: unknown) =>
            typeof v === "number" && Number.isFinite(v) ? `${v.toFixed(2)}x` : "—",
        },
        data: items.map((p) => extractExtraNum(p, "cash_to_revenue")),
      },
      {
        name: "Sloan 应计比率",
        type: "bar",
        yAxisIndex: 1,
        barMaxWidth: 16,
        itemStyle: { color: c[2] ?? "#d97706", opacity: 0.65, borderRadius: [2, 2, 0, 0] },
        tooltip: {
          valueFormatter: (v: unknown) =>
            typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—",
        },
        data: items.map((p) => extractExtraNum(p, "sloan_accrual_ratio")),
      },
    ],
  };
}
