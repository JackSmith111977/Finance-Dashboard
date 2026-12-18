"use client";

import type { EChartsCoreOption } from "echarts";
import { AlertTriangle, CheckCircle2, ChevronDown, ShieldAlert, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { TopLoadingBar } from "@/components/ui/loading-feedback";
import type { FinancialMetricPointDTO, RiskFlagDTO } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import { formatReportPeriodLabel, getHealthGradeMeta } from "../format";
import { buildHealthInsight } from "../insights";
import { InsightBanner } from "./financial-ui-primitives";

interface FinancialHealthCardProps {
  point: FinancialMetricPointDTO | null;
  reportTemplate: string;
  isRefreshing?: boolean;
}

const FLAG_STYLE: Record<RiskFlagDTO["level"], { pill: string; iconClass: string; badge: string }> =
  {
    DANGER: {
      pill: "border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15",
      iconClass: "text-rose-500",
      badge: "高风险",
    },
    WARN: {
      pill: "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15",
      iconClass: "text-amber-500",
      badge: "留意",
    },
    PASS: {
      pill: "border-emerald-500/30 bg-emerald-500/8 hover:bg-emerald-500/12",
      iconClass: "text-emerald-500",
      badge: "通过",
    },
  };

/**
 * 30 秒财务体检带：Studio Minimal .surface-card 外壳、五维能力雷达、5 维分数条、排雷红绿灯与诊断结论。
 */
export function FinancialHealthCard({
  point,
  reportTemplate,
  isRefreshing = false,
}: FinancialHealthCardProps) {
  const chartTheme = useChartTheme();
  const [expandedCode, setExpandedCode] = useState<string | null>(null);

  const dims = point?.health_dimensions;
  const flags = point?.risk_flags ?? [];
  const gradeMeta = getHealthGradeMeta(point?.health_grade);
  const insight = useMemo(() => buildHealthInsight(point), [point]);

  const radarOption = useMemo<EChartsCoreOption>(() => {
    const vals = [
      dims?.profitability ?? 0,
      dims?.growth ?? 0,
      dims?.cash_flow ?? 0,
      dims?.solvency ?? 0,
      dims?.quality ?? 0,
    ];
    const primaryColor = chartTheme.seriesColors[0] ?? gradeMeta.ringColor;

    return {
      backgroundColor: chartTheme.backgroundColor,
      tooltip: {
        trigger: "item",
        backgroundColor: chartTheme.tooltipBackground,
        borderColor: chartTheme.tooltipBorderColor,
        textStyle: {
          color: chartTheme.textPrimary,
          fontFamily: chartTheme.fontFamily,
          fontSize: 12,
        },
      },
      radar: {
        radius: "66%",
        center: ["50%", "52%"],
        splitNumber: 4,
        axisName: {
          color: chartTheme.textMuted,
          fontFamily: chartTheme.fontFamily,
          fontSize: 11,
        },
        splitLine: { lineStyle: { color: chartTheme.splitLineColor, type: "dashed" } },
        splitArea: { areaStyle: { color: ["transparent"] } },
        axisLine: { lineStyle: { color: chartTheme.splitLineColor } },
        indicator: [
          { name: "盈利能力", max: 100 },
          { name: "成长动能", max: 100 },
          { name: "现金含金", max: 100 },
          { name: "偿债安全", max: 100 },
          { name: "资产质量", max: 100 },
        ],
      },
      series: [
        {
          type: "radar",
          symbolSize: 5,
          data: [
            {
              value: vals,
              name: formatReportPeriodLabel(point?.report_date, point?.report_type),
              areaStyle: { opacity: 0.22, color: primaryColor },
              lineStyle: { width: 2, color: primaryColor },
              itemStyle: { color: primaryColor },
            },
          ],
        },
      ],
    };
  }, [chartTheme, dims, gradeMeta.ringColor, point?.report_date, point?.report_type]);

  const activeFlag = flags.find((f) => f.code === expandedCode) ?? null;
  const dimRows = [
    { label: "盈利", score: dims?.profitability },
    { label: "成长", score: dims?.growth },
    { label: "现金", score: dims?.cash_flow },
    { label: "偿债", score: dims?.solvency },
    { label: "质量", score: dims?.quality },
  ];

  return (
    <section className="surface-card relative p-[var(--card-padding)]">
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent)]" />
          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            30 秒财务体检与排雷
          </h3>
          <span className="font-mono-code text-xs text-[var(--text-muted)]">
            {formatReportPeriodLabel(point?.report_date, point?.report_type)}
            {reportTemplate === "BANK" ? " · 银行模板" : ""}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
              gradeMeta.badgeClass,
            )}
          >
            {gradeMeta.label}
          </span>
          <span className="num-tabular text-[28px] leading-[1.05] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            {point?.health_score ?? "—"}
            <span className="ml-0.5 text-xs font-normal text-[var(--text-muted)]">/ 100</span>
          </span>
        </div>
      </div>

      <div className="grid gap-[var(--grid-gap)] lg:grid-cols-12">
        {/* 左侧：五维能力雷达 + 分项分栏 */}
        <div className="flex flex-col justify-between gap-2 rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/35 p-3 lg:col-span-5">
          <div className="h-52 w-full">
            <EChartsCanvas option={radarOption} />
          </div>
          <div className="grid grid-cols-5 gap-1.5 border-t border-dashed border-[var(--hairline)] pt-2 text-center">
            {dimRows.map((d) => (
              <div key={d.label}>
                <div className="text-[10px] text-[var(--text-muted)]">{d.label}</div>
                <div className="num-tabular text-xs font-semibold text-[var(--text-primary)]">
                  {d.score ?? "—"}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 右侧：6 枚排雷红绿灯胶囊 + 详情抽屉 */}
        <div className="flex flex-col justify-between gap-3 lg:col-span-7">
          {flags.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-[var(--radius-card)] border border-dashed border-[var(--hairline)] p-6 text-xs text-[var(--text-muted)]">
              暂无可评估的排雷规则结果
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {flags.map((flag) => {
                const st = FLAG_STYLE[flag.level];
                const isExpanded = expandedCode === flag.code;
                return (
                  <button
                    key={flag.code}
                    type="button"
                    onClick={() => setExpandedCode(isExpanded ? null : flag.code)}
                    style={{ transitionDuration: "var(--duration-fast)" }}
                    className={cn(
                      "flex flex-col gap-1.5 rounded-[var(--radius-card)] border px-3 py-2.5 text-left transition-colors",
                      st.pill,
                      isExpanded && "ring-1 ring-[var(--accent)]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                        {flag.level === "DANGER" ? (
                          <ShieldAlert className={cn("h-3.5 w-3.5 shrink-0", st.iconClass)} />
                        ) : flag.level === "WARN" ? (
                          <AlertTriangle className={cn("h-3.5 w-3.5 shrink-0", st.iconClass)} />
                        ) : (
                          <CheckCircle2 className={cn("h-3.5 w-3.5 shrink-0", st.iconClass)} />
                        )}
                        {flag.title}
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 text-[var(--text-muted)] transition-transform",
                          isExpanded && "rotate-180",
                        )}
                      />
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="num-tabular font-medium text-[var(--text-primary)]">
                        {flag.value}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        阈值 {flag.threshold}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {activeFlag ? (
            <div className="rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5 text-xs">
              <div className="mb-1 flex items-center justify-between font-medium text-[var(--text-primary)]">
                <span>
                  {activeFlag.title}（{FLAG_STYLE[activeFlag.level].badge}）
                </span>
                <span className="num-tabular text-[var(--text-muted)]">
                  实测 {activeFlag.value} ｜ 阈值 {activeFlag.threshold}
                </span>
              </div>
              <p className="leading-relaxed text-[var(--text-secondary)]">{activeFlag.detail}</p>
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              点击任意排雷灯胶囊可展开具体公式实测值、参考阈值与排雷诊断说明。
            </p>
          )}
        </div>
      </div>

      <InsightBanner insight={insight} className="mt-3" />
    </section>
  );
}
