"use client";

import type { ECElementEvent, EChartsCoreOption } from "echarts";
import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { TopLoadingBar } from "@/components/ui/loading-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { FinancialMetricPointDTO } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";

import { formatCnAmount, formatRatioPct, formatReportPeriodLabel, toFiniteNum } from "../format";
import { buildGrowthInsight, extractExtraNum } from "../insights";
import { InsightBanner, ObjectiveKpiTile } from "./financial-ui-primitives";

interface FinancialGrowthSectionProps {
  items: FinancialMetricPointDTO[];
  activePoint: FinancialMetricPointDTO | null;
  selectedReportDate: string | null;
  onSelectReportDate: (reportDate: string) => void;
  isRefreshing?: boolean;
}

/**
 * 维度 ② 成长动能：营收/归母/扣非规模、同比剪刀差、单季环比 QoQ 与 3 年 CAGR。
 */
export function FinancialGrowthSection({
  items,
  activePoint,
  selectedReportDate,
  onSelectReportDate,
  isRefreshing = false,
}: FinancialGrowthSectionProps) {
  const chartTheme = useChartTheme();
  const [windowSize, setWindowSize] = useState<"4" | "8" | "all">("8");

  const visibleItems = useMemo(() => {
    if (windowSize === "4") return items.slice(-4);
    if (windowSize === "8") return items.slice(-8);
    return items;
  }, [items, windowSize]);

  const growthInsight = useMemo(
    () => buildGrowthInsight(visibleItems, activePoint),
    [activePoint, visibleItems],
  );

  const chartOption = useMemo<EChartsCoreOption>(() => {
    const labels = visibleItems.map((i) => formatReportPeriodLabel(i.report_date, i.report_type));
    const activeDate = selectedReportDate ?? activePoint?.report_date ?? null;
    const c = chartTheme.seriesColors;
    const enableZoom = visibleItems.length > 8;

    const barSeries = (
      name: string,
      color: string,
      getter: (p: FinancialMetricPointDTO) => string | null | undefined,
    ) => ({
      name,
      type: "bar",
      barMaxWidth: 20,
      data: visibleItems.map((p) => ({
        value: toFiniteNum(getter(p)),
        itemStyle: {
          color,
          opacity: activeDate && activeDate !== p.report_date ? 0.36 : 1,
          borderRadius: [3, 3, 0, 0],
        },
      })),
    });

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
        valueFormatter: (value: unknown) => {
          const n = typeof value === "number" ? value : Number(value);
          return Number.isFinite(n) ? formatCnAmount(n) : "—";
        },
      },
      legend: { top: 0, textStyle: { color: chartTheme.textMuted, fontSize: 11 } },
      grid: { left: 56, right: 50, top: 36, bottom: enableZoom ? 46 : 26 },
      ...(enableZoom
        ? {
            dataZoom: [
              {
                type: "slider",
                height: 14,
                bottom: 4,
                borderColor: chartTheme.axisLineColor,
                textStyle: { color: chartTheme.textMuted, fontSize: 10 },
              },
            ],
          }
        : {}),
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
            formatter: (v: number) => formatCnAmount(v, 0),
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
        barSeries("营业总收入", c[0] ?? "#2563eb", (p) => p.revenue),
        barSeries("归母净利润", c[1] ?? "#0891b2", (p) => p.parent_net_profit),
        barSeries("扣非净利润", c[3] ?? "#7c3aed", (p) => p.deducted_net_profit),
        {
          name: "营收同比",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 5,
          itemStyle: { color: c[2] ?? "#d97706" },
          tooltip: {
            valueFormatter: (v: unknown) =>
              typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—",
          },
          data: visibleItems.map((p) => toFiniteNum(p.revenue_yoy)),
        },
        {
          name: "归母净利同比",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 5,
          itemStyle: { color: chartTheme.upColor },
          tooltip: {
            valueFormatter: (v: unknown) =>
              typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—",
          },
          data: visibleItems.map((p) => toFiniteNum(p.parent_net_profit_yoy)),
        },
      ],
    };
  }, [activePoint?.report_date, chartTheme, selectedReportDate, visibleItems]);

  const handleBarClick = (params: ECElementEvent) => {
    const idx = params.dataIndex;
    if (typeof idx === "number" && visibleItems[idx]) {
      onSelectReportDate(visibleItems[idx].report_date);
    }
  };

  const revCagr3 = extractExtraNum(activePoint, "revenue_cagr_3y");
  const npCagr3 = extractExtraNum(activePoint, "profit_cagr_3y");
  const revQoq = extractExtraNum(activePoint, "revenue_qoq");
  const npQoq = extractExtraNum(activePoint, "profit_qoq");
  const dedRatio = extractExtraNum(activePoint, "deducted_to_parent_ratio");

  return (
    <section
      id="fin-dim-growth"
      className="surface-card relative scroll-mt-4 p-[var(--card-padding)]"
    >
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            ② 成长动能
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            点击柱体可锁定报告期并同步联动整页五维视图（基准期 &lt;= 0 时同比/CAGR 自动置空）
          </p>
        </div>
        <SegmentedControl
          size="sm"
          value={windowSize}
          onChange={setWindowSize}
          options={[
            { value: "4", label: "近4期" },
            { value: "8", label: "近8期" },
            { value: "all", label: "全部" },
          ]}
        />
      </div>

      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <ObjectiveKpiTile
          label="营收同比 YoY"
          value={formatRatioPct(activePoint?.revenue_yoy, { signed: true, decimals: 1 })}
          sub={
            revQoq !== null ? `环比 ${formatRatioPct(revQoq, { signed: true, decimals: 1 })}` : null
          }
        />
        <ObjectiveKpiTile
          label="归母净利同比 YoY"
          value={formatRatioPct(activePoint?.parent_net_profit_yoy, { signed: true, decimals: 1 })}
          sub={
            npQoq !== null ? `环比 ${formatRatioPct(npQoq, { signed: true, decimals: 1 })}` : null
          }
        />
        <ObjectiveKpiTile
          label="3年营收 CAGR"
          metricKey="cagr_3y"
          value={revCagr3 !== null ? formatRatioPct(revCagr3, { signed: true, decimals: 1 }) : "—"}
        />
        <ObjectiveKpiTile
          label="3年净利 CAGR"
          metricKey="cagr_3y"
          value={npCagr3 !== null ? formatRatioPct(npCagr3, { signed: true, decimals: 1 }) : "—"}
        />
        <ObjectiveKpiTile
          label="扣非净利润"
          value={formatCnAmount(activePoint?.deducted_net_profit, 1)}
        />
        <ObjectiveKpiTile
          label="扣非 / 归母"
          value={dedRatio !== null ? formatRatioPct(dedRatio, { decimals: 1 }) : "—"}
        />
      </div>

      {visibleItems.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-xs text-[var(--text-muted)]">
          暂无成长指标序列
        </div>
      ) : (
        <div className="h-64 w-full">
          <EChartsCanvas option={chartOption} onChartClick={handleBarClick} />
        </div>
      )}

      <InsightBanner insight={growthInsight} className="mt-3" />
    </section>
  );
}
