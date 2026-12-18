"use client";

import type { ECElementEvent, EChartsCoreOption } from "echarts";
import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { TopLoadingBar } from "@/components/ui/loading-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { FinancialMetricPointDTO } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";

import { formatCnAmount, formatReportPeriodLabel, toFiniteNum } from "../format";
import { buildProfitInsight, buildSankeyInsight } from "../insights";
import { InsightBanner } from "./financial-ui-primitives";

interface FinancialProfitSectionProps {
  items: FinancialMetricPointDTO[];
  activePoint: FinancialMetricPointDTO | null;
  selectedReportDate: string | null;
  onSelectReportDate: (reportDate: string) => void;
  isRefreshing?: boolean;
}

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
 * 盈利趋势与利润流向双栏（修正桑基图叶节点向内排版防截断 + 区间切换 + 一句话归因结论）。
 */
export function FinancialProfitSection({
  items,
  activePoint,
  selectedReportDate,
  onSelectReportDate,
  isRefreshing = false,
}: FinancialProfitSectionProps) {
  const chartTheme = useChartTheme();
  const [windowSize, setWindowSize] = useState<"4" | "8" | "all">("8");
  const [sankeyUnit, setSankeyUnit] = useState<"amount" | "ratio">("ratio");

  const visibleItems = useMemo(() => {
    if (windowSize === "4") return items.slice(-4);
    if (windowSize === "8") return items.slice(-8);
    return items;
  }, [items, windowSize]);

  const profitInsight = useMemo(
    () => buildProfitInsight(visibleItems, activePoint),
    [activePoint, visibleItems],
  );
  const sankeyInsight = useMemo(() => buildSankeyInsight(activePoint), [activePoint]);

  const trendOption = useMemo<EChartsCoreOption>(() => {
    const labels = visibleItems.map((i) => formatReportPeriodLabel(i.report_date, i.report_type));
    const activeDate = selectedReportDate ?? activePoint?.report_date ?? null;
    const cRev = chartTheme.seriesColors[0] ?? "#2563eb";
    const cNp = chartTheme.seriesColors[1] ?? "#0891b2";
    const cDed = chartTheme.seriesColors[3] ?? "#7c3aed";
    const cRevYoy = chartTheme.seriesColors[2] ?? "#d97706";
    const cNpYoy = chartTheme.upColor;

    const barSeries = (
      name: string,
      color: string,
      getter: (p: FinancialMetricPointDTO) => string | null | undefined,
    ) => ({
      name,
      type: "bar",
      barMaxWidth: 20,
      data: visibleItems.map((p) => {
        const val = toFiniteNum(getter(p));
        const isSelected = activeDate === p.report_date;
        return {
          value: val,
          itemStyle: {
            color,
            opacity: activeDate && !isSelected ? 0.38 : 1,
            borderRadius: [3, 3, 0, 0],
          },
        };
      }),
    });

    const enableZoom = visibleItems.length > 8;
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
      legend: {
        top: 0,
        textStyle: { color: chartTheme.textMuted, fontFamily: chartTheme.fontFamily, fontSize: 11 },
      },
      grid: { left: 56, right: 50, top: 38, bottom: enableZoom ? 48 : 28 },
      ...(enableZoom
        ? {
            dataZoom: [
              {
                type: "slider",
                height: 16,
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
        axisLabel: { color: chartTheme.textMuted, fontFamily: chartTheme.fontFamily, fontSize: 11 },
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
        barSeries("营业总收入", cRev, (p) => p.revenue),
        barSeries("归母净利润", cNp, (p) => p.parent_net_profit),
        barSeries("扣非净利润", cDed, (p) => p.deducted_net_profit),
        {
          name: "营收同比",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 5,
          itemStyle: { color: cRevYoy },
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
          itemStyle: { color: cNpYoy },
          tooltip: {
            valueFormatter: (v: unknown) =>
              typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—",
          },
          data: visibleItems.map((p) => toFiniteNum(p.parent_net_profit_yoy)),
        },
      ],
    };
  }, [activePoint?.report_date, chartTheme, selectedReportDate, visibleItems]);

  const sankeyOption = useMemo<EChartsCoreOption>(() => {
    const sankey = activePoint?.sankey;
    const revNum = toFiniteNum(activePoint?.revenue);
    if (!sankey || !sankey.links?.length) {
      return {};
    }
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
  }, [activePoint?.revenue, activePoint?.sankey, chartTheme, sankeyUnit]);

  const handleTrendClick = (params: ECElementEvent) => {
    const idx = params.dataIndex;
    if (typeof idx === "number" && visibleItems[idx]) {
      onSelectReportDate(visibleItems[idx].report_date);
    }
  };

  return (
    <section className="grid gap-[var(--grid-gap)] lg:grid-cols-12">
      {/* 左栏：营收与归母净利趋势 */}
      <div className="surface-card relative flex flex-col justify-between p-[var(--card-padding)] lg:col-span-6">
        <TopLoadingBar active={isRefreshing} />
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                规模与成长趋势
              </h3>
              <p className="text-xs text-[var(--text-muted)]">点击柱体锁定并联动整页报告期快照</p>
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
          {visibleItems.length === 0 ? (
            <div className="flex h-[340px] items-center justify-center text-xs text-[var(--text-muted)]">
              暂无趋势指标序列
            </div>
          ) : (
            <div className="h-[340px] w-full">
              <EChartsCanvas option={trendOption} onChartClick={handleTrendClick} />
            </div>
          )}
        </div>
        <InsightBanner insight={profitInsight} className="mt-3" />
      </div>

      {/* 右栏：利润流向桑基图 */}
      <div className="surface-card relative flex flex-col justify-between p-[var(--card-padding)] lg:col-span-6">
        <TopLoadingBar active={isRefreshing} />
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                利润流向桑基图
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}{" "}
                收入转化与成本消耗流向
              </p>
            </div>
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
            <div className="flex h-[340px] items-center justify-center text-xs text-[var(--text-muted)]">
              当期明细科目不足以绘制桑基流向图
            </div>
          ) : (
            <div className="h-[340px] w-full">
              <EChartsCanvas option={sankeyOption} />
            </div>
          )}
        </div>
        <InsightBanner insight={sankeyInsight} className="mt-3" />
      </div>
    </section>
  );
}
