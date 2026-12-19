import type { EChartsCoreOption } from "echarts";

import type { FinancialMetricPointDTO } from "@/lib/api/client";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import { formatCnAmount, formatReportPeriodLabel, toFiniteNum } from "../format";
import { extractExtraNum } from "../insights";

const SANKEY_CATEGORY_PALETTE: Record<string, string> = {
  revenue: "#2563eb",
  income_source: "#0891b2",
  cost: "#64748b",
  pool: "#6366f1",
  expense: "#d97706",
  tax: "#7c3aed",
  profit: "#16a34a",
};

/**
 * 构建防截断利润流向桑基图 ECharts Option（右侧 132px 安全槽位 + 零孤立节点）。
 */
export function buildSankeyOption(
  activePoint: FinancialMetricPointDTO | null,
  sankeyUnit: "amount" | "ratio",
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const sankey = activePoint?.sankey;
  const revNum = toFiniteNum(activePoint?.revenue);
  if (!sankey || !sankey.links?.length) return {};

  const sourcesSet = new Set((sankey.links ?? []).map((l) => l.source));
  const targetsSet = new Set((sankey.links ?? []).map((l) => l.target));

  return {
    backgroundColor: chartTheme.backgroundColor,
    tooltip: {
      trigger: "item",
      backgroundColor: chartTheme.tooltipBackground,
      borderColor: chartTheme.tooltipBorderColor,
      textStyle: {
        color: chartTheme.textPrimary,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 12,
      },
      formatter: (params: unknown) => {
        const p = params as {
          dataType?: string;
          name?: string;
          value?: number;
          data?: { source?: string; target?: string; value?: number };
        };
        if (p.dataType === "edge" && p.data) {
          const val = Number(p.data.value ?? 0);
          const pctStr =
            revNum && revNum > 0 ? `（占营收 ${((val / revNum) * 100).toFixed(1)}%）` : "";
          return `${p.data.source} → ${p.data.target}<br/><b>${formatCnAmount(val)}</b>${pctStr}`;
        }
        const nodeVal = Number(p.value ?? 0);
        const pctStr =
          revNum && revNum > 0 ? `（占营收 ${((nodeVal / revNum) * 100).toFixed(1)}%）` : "";
        return `${p.name ?? ""}<br/><b>${formatCnAmount(nodeVal)}</b>${pctStr}`;
      },
    },
    series: [
      {
        type: "sankey",
        left: 12,
        right: 132,
        top: 24,
        bottom: 24,
        nodeWidth: 12,
        nodeGap: 12,
        draggable: false,
        emphasis: { focus: "adjacency" },
        lineStyle: { color: "gradient", curveness: 0.45, opacity: 0.34 },
        label: {
          position: "right",
          distance: 6,
          width: 122,
          overflow: "truncate",
          color: chartTheme.textPrimary,
          fontFamily: chartTheme.fontFamily,
          fontSize: 11,
          formatter: (params: unknown) => {
            const p = params as { name?: string; value?: number };
            const val = Number(p.value ?? 0);
            if (sankeyUnit === "ratio" && revNum && revNum > 0) {
              return `${p.name ?? ""} ${((val / revNum) * 100).toFixed(1)}%`;
            }
            return `${p.name ?? ""} ${formatCnAmount(val, 1)}`;
          },
        },
        labelLayout: { moveOverlap: "shiftY" },
        data: (sankey.nodes ?? [])
          .filter((n) => sourcesSet.has(n.name) || targetsSet.has(n.name))
          .map((n) => ({
            name: n.name,
            itemStyle: {
              color: SANKEY_CATEGORY_PALETTE[n.category] ?? chartTheme.seriesColors[0],
              borderWidth: 0,
            },
          })),
        links: (sankey.links ?? []).map((l) => ({
          source: l.source,
          target: l.target,
          value: toFiniteNum(l.value) ?? 0,
        })),
      },
    ],
  };
}

/**
 * 构建盈利回报率演变折线图（毛利率 / 归母净利率 / ROE / ROIC / ROA）。
 */
export function buildReturnTrendOption(
  items: FinancialMetricPointDTO[],
  isFinancial: boolean,
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const labels = items.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const c = chartTheme.seriesColors;
  const series = [
    ...(!isFinancial
      ? [
          {
            name: "毛利率",
            type: "line",
            smooth: true,
            itemStyle: { color: c[0] ?? "#2563eb" },
            data: items.map((p) => toFiniteNum(p.gross_margin)),
          },
        ]
      : []),
    {
      name: "归母净利率",
      type: "line",
      smooth: true,
      itemStyle: { color: c[1] ?? "#0891b2" },
      data: items.map((p) => extractExtraNum(p, "parent_net_margin") ?? toFiniteNum(p.net_margin)),
    },
    {
      name: "ROE",
      type: "line",
      smooth: true,
      itemStyle: { color: c[2] ?? "#d97706" },
      data: items.map((p) => toFiniteNum(p.roe)),
    },
    ...(!isFinancial
      ? [
          {
            name: "ROIC",
            type: "line",
            smooth: true,
            itemStyle: { color: c[3] ?? "#7c3aed" },
            data: items.map((p) => toFiniteNum(p.roic)),
          },
        ]
      : []),
    {
      name: "ROA",
      type: "line",
      smooth: true,
      lineStyle: { type: "dashed", width: 1.5 },
      itemStyle: { color: c[4] ?? "#64748b" },
      data: items.map((p) => extractExtraNum(p, "roa")),
    },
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
    series,
  };
}

/**
 * 构建期间四费细分占比折线图（销售 / 管理 / 研发 / 财务 / 期间总费用率）。
 */
export function buildExpenseTrendOption(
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
        formatter: (v: number) => `${(v * 100).toFixed(1)}%`,
      },
    },
    series: [
      {
        name: "期间总费用率",
        type: "line",
        smooth: true,
        lineStyle: { width: 2 },
        itemStyle: { color: c[0] ?? "#2563eb" },
        data: items.map((p) => extractExtraNum(p, "period_expense_ratio")),
      },
      {
        name: "销售费用率",
        type: "line",
        smooth: true,
        itemStyle: { color: c[2] ?? "#d97706" },
        data: items.map((p) => extractExtraNum(p, "selling_expense_ratio")),
      },
      {
        name: "管理费用率",
        type: "line",
        smooth: true,
        itemStyle: { color: c[1] ?? "#0891b2" },
        data: items.map((p) => extractExtraNum(p, "admin_expense_ratio")),
      },
      {
        name: "研发费用率",
        type: "line",
        smooth: true,
        itemStyle: { color: c[3] ?? "#7c3aed" },
        data: items.map((p) => extractExtraNum(p, "rd_expense_ratio")),
      },
      {
        name: "财务费用率",
        type: "line",
        smooth: true,
        lineStyle: { type: "dashed" },
        itemStyle: { color: c[4] ?? "#64748b" },
        data: items.map((p) => extractExtraNum(p, "finance_expense_ratio")),
      },
    ],
  };
}
