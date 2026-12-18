import type { EChartsCoreOption } from "echarts";

import type { FinancialMetricPointDTO } from "@/lib/api/client";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import { formatCnAmount, formatReportPeriodLabel, toFiniteNum } from "../format";

/**
 * 构建现金流质量（或银行成本收入比）图表 ECharts Option。
 */
export function buildQualityLeftOption(
  items: FinancialMetricPointDTO[],
  isFinancial: boolean,
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const labels = items.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const c1 = chartTheme.seriesColors[0] ?? "#2563eb";
  const c2 = chartTheme.seriesColors[1] ?? "#0891b2";
  const c3 = chartTheme.seriesColors[2] ?? "#d97706";
  const c4 = chartTheme.seriesColors[3] ?? "#7c3aed";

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
        valueFormatter: (v: unknown) =>
          typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—",
      },
      legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
      grid: { left: 48, right: 32, top: 36, bottom: 26 },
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
          name: "ROE",
          type: "line",
          smooth: true,
          itemStyle: { color: c1 },
          data: items.map((p) => toFiniteNum(p.roe)),
        },
        {
          name: "净利率",
          type: "line",
          smooth: true,
          itemStyle: { color: c2 },
          data: items.map((p) => toFiniteNum(p.net_margin)),
        },
        {
          name: "成本收入比",
          type: "line",
          smooth: true,
          itemStyle: { color: c3 },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: chartTheme.textMuted, type: "dashed", width: 1 },
            label: { formatter: "35% 集约线", color: chartTheme.textMuted, fontSize: 10 },
            data: [{ yAxis: 0.35 }],
          },
          data: items.map((p) =>
            toFiniteNum(p.extra_metrics?.cost_to_income_ratio as string | undefined),
          ),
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
    grid: { left: 56, right: 20, top: 36, bottom: 26 },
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
        barMaxWidth: 20,
        itemStyle: { color: c1, borderRadius: [3, 3, 0, 0] },
        data: items.map((p) => toFiniteNum(p.parent_net_profit)),
      },
      {
        name: "经营现金流 OCF",
        type: "bar",
        barMaxWidth: 20,
        itemStyle: { color: c2, borderRadius: [3, 3, 0, 0] },
        data: items.map((p) => toFiniteNum(p.operating_cash_flow)),
      },
      {
        name: "自由现金流 FCF",
        type: "line",
        smooth: true,
        symbolSize: 6,
        itemStyle: { color: c4 },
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
 * 构建盈利回报率演变折线图 ECharts Option。
 */
export function buildQualityMarginOption(
  items: FinancialMetricPointDTO[],
  isFinancial: boolean,
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const labels = items.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const colors = chartTheme.seriesColors;
  const series = [
    ...(!isFinancial
      ? [
          {
            name: "毛利率",
            type: "line",
            smooth: true,
            itemStyle: { color: colors[0] ?? "#2563eb" },
            data: items.map((p) => toFiniteNum(p.gross_margin)),
          },
        ]
      : []),
    {
      name: "净利率",
      type: "line",
      smooth: true,
      itemStyle: { color: colors[1] ?? "#0891b2" },
      data: items.map((p) => toFiniteNum(p.net_margin)),
    },
    {
      name: "ROE",
      type: "line",
      smooth: true,
      itemStyle: { color: colors[2] ?? "#d97706" },
      markLine: {
        silent: true,
        symbol: "none",
        lineStyle: { color: chartTheme.textMuted, type: "dashed", width: 1 },
        label: { formatter: "ROE 15% 优秀线", color: chartTheme.textMuted, fontSize: 10 },
        data: [{ yAxis: 0.15 }],
      },
      data: items.map((p) => toFiniteNum(p.roe)),
    },
    ...(!isFinancial
      ? [
          {
            name: "ROIC",
            type: "line",
            smooth: true,
            itemStyle: { color: colors[3] ?? "#7c3aed" },
            data: items.map((p) => toFiniteNum(p.roic)),
          },
        ]
      : []),
  ];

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
    grid: { left: 48, right: 32, top: 34, bottom: 26 },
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
    series,
  };
}
