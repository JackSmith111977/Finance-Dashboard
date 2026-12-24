import type { EChartsCoreOption } from "echarts";

import { formatCnAmount, formatReportPeriodLabel, toFiniteNum } from "@/features/financials/format";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import type { RevenueBreakdownItem, RevenueBreakdownPeriodSeries } from "../api/operations-api";

/**
 * 构建主营构成历史 100% 堆叠柱状图（多期）或横向条形图（单期）ECharts Option。
 */
export function buildRevenueBreakdownOption(
  historySeries: RevenueBreakdownPeriodSeries[],
  currentItems: RevenueBreakdownItem[],
  theme: ChartThemeConfig,
): EChartsCoreOption {
  const baseTooltip = {
    backgroundColor: theme.tooltipBackground,
    borderColor: theme.tooltipBorderColor,
    borderWidth: 1,
    textStyle: {
      color: theme.textPrimary,
      fontFamily: theme.fontFamily,
      fontSize: 12,
    },
    extraCssText: `box-shadow: ${theme.tooltipShadow}; border-radius: 10px;`,
  };

  if (historySeries.length <= 1) {
    const sorted = [...currentItems].slice(0, 8).reverse();
    const names = sorted.map((it) => it.item_name);
    const values = sorted.map((it) => {
      const r = toFiniteNum(it.revenue_ratio);
      return r !== null ? Number((r * 100).toFixed(2)) : 0;
    });
    return {
      backgroundColor: theme.backgroundColor,
      tooltip: {
        ...baseTooltip,
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const first = list[0] as { dataIndex?: number } | undefined;
          const item = first?.dataIndex !== undefined ? sorted[first.dataIndex] : undefined;
          if (!item) return "";
          const ratio = toFiniteNum(item.revenue_ratio);
          return [
            `<div style="font-weight:600;margin-bottom:4px">${item.item_name}</div>`,
            `<div>收入：${formatCnAmount(item.revenue)}</div>`,
            `<div>占比：${ratio !== null ? `${(ratio * 100).toFixed(2)}%` : "—"}</div>`,
          ].join("");
        },
      },
      grid: { top: 18, right: 56, bottom: 24, left: 10, containLabel: true },
      xAxis: {
        type: "value",
        max: 100,
        axisLabel: {
          color: theme.textMuted,
          fontFamily: theme.monoFontFamily,
          fontSize: 11,
          formatter: "{value}%",
        },
        splitLine: { lineStyle: { color: theme.splitLineColor } },
      },
      yAxis: {
        type: "category",
        data: names,
        axisLine: { lineStyle: { color: theme.axisLineColor } },
        axisLabel: {
          color: theme.textPrimary,
          fontFamily: theme.fontFamily,
          fontSize: 11,
          width: 108,
          overflow: "truncate",
        },
      },
      series: [
        {
          type: "bar",
          data: values,
          barMaxWidth: 20,
          itemStyle: {
            borderRadius: [0, 6, 6, 0],
            color: theme.seriesColors[0] ?? "#2563eb",
          },
          label: {
            show: true,
            position: "right",
            color: theme.textMuted,
            fontFamily: theme.monoFontFamily,
            fontSize: 11,
            formatter: "{c}%",
          },
        },
      ],
    };
  }

  // 多期 100% 堆叠柱：按最新一期及历史出现频率汇总系列名称
  const nameTotals = new Map<string, number>();
  for (const period of historySeries) {
    for (const item of period.items ?? []) {
      const rev = toFiniteNum(item.revenue) ?? 0;
      nameTotals.set(item.item_name, (nameTotals.get(item.item_name) ?? 0) + rev);
    }
  }
  const orderedNames = [...nameTotals.entries()]
    .sort((a, b) => {
      if (a[0] === "其他") return 1;
      if (b[0] === "其他") return -1;
      return b[1] - a[1];
    })
    .slice(0, 6)
    .map(([name]) => name);

  const xLabels = historySeries.map((p) => formatReportPeriodLabel(p.report_date));
  const series = orderedNames.map((name, idx) => ({
    name,
    type: "bar",
    stack: "revenue",
    barMaxWidth: 42,
    emphasis: { focus: "series" },
    itemStyle: {
      color: theme.seriesColors[idx % theme.seriesColors.length] ?? "#2563eb",
      borderRadius: idx === orderedNames.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0],
    },
    data: historySeries.map((p) => {
      const pItems = p.items ?? [];
      const found = pItems.find((it) => it.item_name === name);
      const ratio = toFiniteNum(found?.revenue_ratio);
      if (ratio !== null) return Number((ratio * 100).toFixed(2));
      const totalRev = pItems.reduce((acc, it) => acc + (toFiniteNum(it.revenue) ?? 0), 0);
      const curRev = toFiniteNum(found?.revenue) ?? 0;
      return totalRev > 0 ? Number(((curRev / totalRev) * 100).toFixed(2)) : 0;
    }),
  }));

  return {
    backgroundColor: theme.backgroundColor,
    tooltip: {
      ...baseTooltip,
      trigger: "axis",
      axisPointer: { type: "shadow" },
      valueFormatter: (v: unknown) => (typeof v === "number" ? `${v.toFixed(2)}%` : "—"),
    },
    legend: {
      type: "scroll",
      top: 0,
      left: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 10,
      textStyle: {
        color: theme.textMuted,
        fontFamily: theme.fontFamily,
        fontSize: 11,
      },
    },
    grid: { top: 34, right: 16, bottom: 26, left: 8, containLabel: true },
    xAxis: {
      type: "category",
      data: xLabels,
      axisLine: { lineStyle: { color: theme.axisLineColor } },
      axisLabel: {
        color: theme.textMuted,
        fontFamily: theme.monoFontFamily,
        fontSize: 11,
      },
    },
    yAxis: {
      type: "value",
      max: 100,
      axisLabel: {
        color: theme.textMuted,
        fontFamily: theme.monoFontFamily,
        fontSize: 11,
        formatter: "{value}%",
      },
      splitLine: { lineStyle: { color: theme.splitLineColor } },
    },
    series,
  };
}
