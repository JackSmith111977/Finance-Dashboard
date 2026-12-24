import type { EChartsCoreOption } from "echarts";

import { toFiniteNum } from "@/features/financials/format";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import type { DividendAnnualSummary } from "../api/operations-api";

/**
 * 构建历年每股（或每份）现金派现总额柱状图 ECharts Option。
 */
export function buildAnnualDividendsOption(
  annualSummary: DividendAnnualSummary[],
  isEtf: boolean,
  theme: ChartThemeConfig,
): EChartsCoreOption {
  const unit = isEtf ? "元/份" : "元/股";
  const decimals = isEtf ? 3 : 2;
  const years = annualSummary.map((row) => String(row.year));
  const values = annualSummary.map((row) => {
    const val = toFiniteNum(row.total_cash_per_share);
    return val !== null ? Number(val.toFixed(isEtf ? 4 : 3)) : 0;
  });

  return {
    backgroundColor: theme.backgroundColor,
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      backgroundColor: theme.tooltipBackground,
      borderColor: theme.tooltipBorderColor,
      borderWidth: 1,
      textStyle: {
        color: theme.textPrimary,
        fontFamily: theme.fontFamily,
        fontSize: 12,
      },
      extraCssText: `box-shadow: ${theme.tooltipShadow}; border-radius: 10px;`,
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [];
        const first = list[0] as { dataIndex?: number } | undefined;
        const row = first?.dataIndex !== undefined ? annualSummary[first.dataIndex] : undefined;
        if (!row) return "";
        const val = toFiniteNum(row.total_cash_per_share);
        return [
          `<div style="font-weight:600;margin-bottom:4px">${row.year} 年除权派现</div>`,
          `<div>合计：${val !== null ? `${val.toFixed(decimals)} ${unit}` : "—"}</div>`,
          `<div>频次：${row.event_count} 次</div>`,
        ].join("");
      },
    },
    grid: { top: 26, right: 16, bottom: 26, left: 10, containLabel: true },
    xAxis: {
      type: "category",
      data: years,
      axisLine: { lineStyle: { color: theme.axisLineColor } },
      axisLabel: {
        color: theme.textMuted,
        fontFamily: theme.monoFontFamily,
        fontSize: 11,
      },
    },
    yAxis: {
      type: "value",
      name: unit,
      nameTextStyle: {
        color: theme.textMuted,
        fontSize: 10,
        padding: [0, 0, 0, 12],
      },
      axisLabel: {
        color: theme.textMuted,
        fontFamily: theme.monoFontFamily,
        fontSize: 11,
      },
      splitLine: { lineStyle: { color: theme.splitLineColor } },
    },
    series: [
      {
        name: "年度派现",
        type: "bar",
        data: values,
        barMaxWidth: 34,
        itemStyle: {
          color: theme.seriesColors[1] ?? "#10b981",
          borderRadius: [6, 6, 0, 0],
        },
        label: {
          show: annualSummary.length <= 12,
          position: "top",
          color: theme.textMuted,
          fontFamily: theme.monoFontFamily,
          fontSize: 10,
          formatter: (p: { value?: unknown }) =>
            typeof p.value === "number" ? p.value.toFixed(decimals) : "",
        },
      },
    ],
  };
}
