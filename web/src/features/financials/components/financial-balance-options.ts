import type { EChartsCoreOption } from "echarts";

import type { BalanceSliceDTO, FinancialMetricPointDTO } from "@/lib/api/client";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";

import { formatCnAmount, formatReportPeriodLabel, toFiniteNum } from "../format";

export const ASSET_SLICE_COLORS: Record<string, string> = {
  cash_and_equivalents: "#16a34a",
  accounts_receivable: "#0891b2",
  prepayments: "#14b8a6",
  inventory: "#d97706",
  fixed_and_cip: "#2563eb",
  goodwill_and_intangible: "#e11d48",
  long_term_equity_investment: "#7c3aed",
  financial_investments: "#6366f1",
  other_assets: "#64748b",
  loans_and_advances: "#2563eb",
  cash_and_pbc: "#16a34a",
};

export const LIAB_SLICE_COLORS: Record<string, string> = {
  parent_equity: "#16a34a",
  minority_equity: "#0891b2",
  total_equity: "#16a34a",
  non_interest_liabilities: "#64748b",
  customer_deposits: "#0891b2",
  other_liabilities: "#94a3b8",
  long_term_debt: "#d97706",
  short_term_debt: "#e11d48",
  interbank_bonds: "#d97706",
};

/**
 * 构建资产或负债权益单期环形图 ECharts Option（支持点击切片高亮）。
 */
export function buildBalanceDonutOption(
  title: string,
  centerValue: string,
  centerSub: string,
  slices: BalanceSliceDTO[],
  colorMap: Record<string, string>,
  chartTheme: ChartThemeConfig,
  focusedKey: string | null,
): EChartsCoreOption {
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
          name?: string;
          value?: number;
          percent?: number;
          data?: { composition?: string };
        };
        const compLine = p.data?.composition
          ? `<div style="margin-top:3px;font-size:11px;color:${chartTheme.textMuted}">${p.data.composition}</div>`
          : "";
        return `${p.name ?? ""}<br/><b>${formatCnAmount(p.value)}</b>（${Number(p.percent ?? 0).toFixed(1)}%）${compLine}`;
      },
    },
    title: {
      text: centerValue,
      subtext: `${title}\n${centerSub}`,
      left: "center",
      top: "37%",
      itemGap: 4,
      textStyle: {
        color: chartTheme.textPrimary,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 14,
        fontWeight: 700,
      },
      subtextStyle: {
        color: chartTheme.textMuted,
        fontFamily: chartTheme.fontFamily,
        fontSize: 11,
        lineHeight: 15,
      },
    },
    series: [
      {
        type: "pie",
        radius: ["54%", "78%"],
        center: ["50%", "50%"],
        avoidLabelOverlap: true,
        itemStyle: { borderRadius: 4, borderColor: "transparent", borderWidth: 1.5 },
        label: { show: false },
        data: slices.map((s) => ({
          name: s.label,
          sliceKey: s.key,
          composition: s.composition ?? "",
          value: toFiniteNum(s.value) ?? 0,
          itemStyle: {
            color: colorMap[s.key] ?? "#64748b",
            opacity: focusedKey && focusedKey !== s.key ? 0.32 : 1,
          },
        })),
      },
    ],
  };
}

/**
 * 构建近多期资产/负债结构 100% 堆叠柱状图 ECharts Option。
 */
export function buildBalanceHistoryOption(
  kind: "asset" | "liab",
  items: FinancialMetricPointDTO[],
  chartTheme: ChartThemeConfig,
): EChartsCoreOption {
  const valid = items.filter((p) => p.balance_structure);
  const labels = valid.map((p) => formatReportPeriodLabel(p.report_date, p.report_type));
  const keyMap = new Map<string, string>();

  for (const pt of valid) {
    const slices =
      kind === "asset"
        ? (pt.balance_structure?.assets_slices ?? [])
        : (pt.balance_structure?.liabilities_equity_slices ?? []);
    for (const s of slices) keyMap.set(s.key, s.label);
  }

  const colors = kind === "asset" ? ASSET_SLICE_COLORS : LIAB_SLICE_COLORS;
  const series = Array.from(keyMap.entries()).map(([key, label]) => ({
    name: label,
    type: "bar",
    stack: "total",
    barMaxWidth: 30,
    itemStyle: { color: colors[key] ?? "#64748b" },
    data: valid.map((pt) => {
      const slices =
        kind === "asset"
          ? (pt.balance_structure?.assets_slices ?? [])
          : (pt.balance_structure?.liabilities_equity_slices ?? []);
      const match = slices.find((s) => s.key === key);
      const pct = toFiniteNum(match?.ratio);
      return pct !== null ? Number((pct * 100).toFixed(2)) : 0;
    }),
  }));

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
      valueFormatter: (v: unknown) => `${Number(v ?? 0).toFixed(1)}%`,
    },
    legend: {
      top: 0,
      textStyle: { color: chartTheme.textMuted, fontFamily: chartTheme.fontFamily, fontSize: 11 },
    },
    grid: { left: 42, right: 16, top: 38, bottom: 26 },
    xAxis: {
      type: "category",
      data: labels,
      axisLine: { lineStyle: { color: chartTheme.axisLineColor } },
      axisLabel: { color: chartTheme.textMuted, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      max: 100,
      splitLine: { lineStyle: { color: chartTheme.splitLineColor, type: "dashed" } },
      axisLabel: {
        color: chartTheme.textMuted,
        fontFamily: chartTheme.monoFontFamily,
        fontSize: 11,
        formatter: "{value}%",
      },
    },
    series,
  };
}
