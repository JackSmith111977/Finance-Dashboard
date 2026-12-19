"use client";

import type { EChartsCoreOption, ECElementEvent } from "echarts";
import { ShieldCheck, X } from "lucide-react";
import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { TopLoadingBar } from "@/components/ui/loading-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { BalanceSliceDTO, FinancialMetricPointDTO } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import {
  formatCnAmount,
  formatMultiple,
  formatRatioPct,
  formatReportPeriodLabel,
  toFiniteNum,
} from "../format";
import { buildBalanceInsight } from "../insights";
import {
  ASSET_SLICE_COLORS,
  buildBalanceDonutOption,
  buildBalanceHistoryOption,
  LIAB_SLICE_COLORS,
} from "./financial-balance-options";
import { InsightBanner, MetricHelpTip } from "./financial-ui-primitives";
import { BalanceSolvencyStrip, SafetyGaugeBar } from "./safety-gauge-bar";

interface FinancialBalanceCardProps {
  items: FinancialMetricPointDTO[];
  activePoint: FinancialMetricPointDTO | null;
  reportTemplate: string;
  onSelectReportDate: (reportDate: string) => void;
  isRefreshing?: boolean;
}

interface FocusedSlice {
  side: "asset" | "liab";
  key: string;
  label: string;
  composition?: string | null;
}

interface DonutColumnProps {
  side: "asset" | "liab";
  heading: string;
  option: EChartsCoreOption;
  slices: BalanceSliceDTO[];
  colors: Record<string, string>;
  focusedSlice: FocusedSlice | null;
  onToggle: (side: "asset" | "liab", key: string, label: string, comp?: string | null) => void;
}

function BalanceDonutColumn({
  side,
  heading,
  option,
  slices,
  colors,
  focusedSlice,
  onToggle,
}: DonutColumnProps) {
  return (
    <div className="grid items-center gap-2 rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/30 p-3 sm:grid-cols-12">
      <div className="h-52 sm:col-span-6">
        <EChartsCanvas
          option={option}
          onChartClick={(params) => {
            const data = params.data as
              { sliceKey?: string; name?: string; composition?: string } | undefined;
            if (data?.sliceKey && data?.name) {
              onToggle(side, data.sliceKey, data.name, data.composition ?? null);
            }
          }}
        />
      </div>
      <div className="space-y-1 sm:col-span-6">
        <div className="mb-1 text-xs font-semibold text-[var(--text-primary)]">{heading}</div>
        {slices.map((s) => {
          const isActive = focusedSlice?.side === side && focusedSlice.key === s.key;
          return (
            <button
              key={s.key}
              type="button"
              title={s.composition ?? undefined}
              onClick={() => onToggle(side, s.key, s.label, s.composition ?? null)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-[var(--radius-xs)] px-1.5 py-1 text-left text-xs transition-colors hover:bg-[var(--surface)]",
                isActive && "bg-[var(--surface)] ring-1 ring-[var(--accent)]",
              )}
            >
              <span className="flex items-center gap-1.5 truncate text-[var(--text-secondary)]">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: colors[s.key] ?? "#64748b" }}
                />
                {s.label}
              </span>
              <span className="num-tabular shrink-0 text-[var(--text-primary)]">
                {formatCnAmount(s.value, 1)}{" "}
                <span className="text-[11px] text-[var(--text-muted)]">
                  {formatRatioPct(s.ratio, { decimals: 1 })}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 全宽视觉王牌：资产负债双环结构（可点切片追看历史与表内科目口径）、偿债安全垫与 100% 堆叠演变。
 */
export function FinancialBalanceCard({
  items,
  activePoint,
  reportTemplate,
  onSelectReportDate,
  isRefreshing = false,
}: FinancialBalanceCardProps) {
  const chartTheme = useChartTheme();
  const [viewMode, setViewMode] = useState<"donut" | "history">("donut");
  const [focusedSlice, setFocusedSlice] = useState<FocusedSlice | null>(null);

  const bal = activePoint?.balance_structure;
  const isBank = reportTemplate === "BANK";
  const insight = useMemo(
    () => buildBalanceInsight(activePoint, reportTemplate),
    [activePoint, reportTemplate],
  );

  const leftDonut = useMemo(
    () =>
      bal
        ? buildBalanceDonutOption(
            "资产总计",
            formatCnAmount(bal.total_assets, 1),
            formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type),
            bal.assets_slices ?? [],
            ASSET_SLICE_COLORS,
            chartTheme,
            focusedSlice?.side === "asset" ? focusedSlice.key : null,
          )
        : {},
    [activePoint?.report_date, activePoint?.report_type, bal, chartTheme, focusedSlice],
  );

  const rightDonut = useMemo(
    () =>
      bal
        ? buildBalanceDonutOption(
            "资产负债率",
            formatRatioPct(bal.debt_to_asset, { decimals: 1 }),
            bal.interest_bearing_debt_ratio
              ? `有息债率 ${formatRatioPct(bal.interest_bearing_debt_ratio, { decimals: 1 })}`
              : "资本与负债来源",
            bal.liabilities_equity_slices ?? [],
            LIAB_SLICE_COLORS,
            chartTheme,
            focusedSlice?.side === "liab" ? focusedSlice.key : null,
          )
        : {},
    [bal, chartTheme, focusedSlice],
  );

  const assetHistOption = useMemo(
    () => buildBalanceHistoryOption("asset", items, chartTheme),
    [chartTheme, items],
  );
  const liabHistOption = useMemo(
    () => buildBalanceHistoryOption("liab", items, chartTheme),
    [chartTheme, items],
  );

  const handleHistoryClick = (params: ECElementEvent) => {
    const valid = items.filter((p) => p.balance_structure);
    const idx = params.dataIndex;
    if (typeof idx === "number" && valid[idx]) {
      onSelectReportDate(valid[idx].report_date);
    }
  };

  const toggleSlice = (
    side: "asset" | "liab",
    key: string,
    label: string,
    composition?: string | null,
  ) => {
    setFocusedSlice((prev) =>
      prev && prev.side === side && prev.key === key ? null : { side, key, label, composition },
    );
  };

  const focusedHistory = useMemo(() => {
    if (!focusedSlice) return [];
    return items
      .filter((pt) => pt.balance_structure)
      .slice(-5)
      .map((pt) => {
        const list =
          focusedSlice.side === "asset"
            ? (pt.balance_structure?.assets_slices ?? [])
            : (pt.balance_structure?.liabilities_equity_slices ?? []);
        const found = list.find((s) => s.key === focusedSlice.key);
        return {
          label: formatReportPeriodLabel(pt.report_date, pt.report_type),
          value: found?.value ?? null,
          ratio: found?.ratio ?? null,
        };
      });
  }, [focusedSlice, items]);

  const cashVal = toFiniteNum(bal?.cash_and_equivalents) ?? 0;
  const stDebtVal = toFiniteNum(bal?.short_term_debt);
  const ibDebtVal = toFiniteNum(bal?.interest_bearing_debt);
  const cashToSt = toFiniteNum(bal?.cash_to_short_debt);
  const ldr = toFiniteNum(
    typeof activePoint?.extra_metrics?.loan_to_deposit_ratio === "string" ||
      typeof activePoint?.extra_metrics?.loan_to_deposit_ratio === "number"
      ? activePoint.extra_metrics.loan_to_deposit_ratio
      : null,
  );

  return (
    <section
      id="fin-dim-balance"
      className="surface-card relative scroll-mt-4 p-[var(--card-padding)]"
    >
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            ④ 资产结构与偿债安全
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            点击任意环图切片或图例追看表内科目口径与近多期占比变化（
            {formatReportPeriodLabel(activePoint?.report_date, activePoint?.report_type)}）
          </p>
        </div>
        <SegmentedControl
          size="sm"
          value={viewMode}
          onChange={setViewMode}
          options={[
            { value: "donut", label: "单期双环结构" },
            { value: "history", label: "历史演变 (100%)" },
          ]}
        />
      </div>

      <BalanceSolvencyStrip activePoint={activePoint} reportTemplate={reportTemplate} />
      <InsightBanner insight={insight} className="mb-4" />

      {!bal ? (
        <div className="flex h-56 items-center justify-center text-xs text-[var(--text-muted)]">
          暂无资产负债构成数据
        </div>
      ) : viewMode === "donut" ? (
        <div className="space-y-4">
          <div className="grid gap-[var(--grid-gap)] lg:grid-cols-2">
            <BalanceDonutColumn
              side="asset"
              heading="资产去向构成"
              option={leftDonut}
              slices={bal.assets_slices ?? []}
              colors={ASSET_SLICE_COLORS}
              focusedSlice={focusedSlice}
              onToggle={toggleSlice}
            />
            <BalanceDonutColumn
              side="liab"
              heading="资本与负债来源"
              option={rightDonut}
              slices={bal.liabilities_equity_slices ?? []}
              colors={LIAB_SLICE_COLORS}
              focusedSlice={focusedSlice}
              onToggle={toggleSlice}
            />
          </div>

          {/* 选中切片时展示表内科目构成与近多期占比演变 */}
          {focusedSlice && focusedHistory.length > 0 ? (
            <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/50 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    「{focusedSlice.label}」近 {focusedHistory.length} 期金额与结构占比演变
                  </span>
                  {focusedSlice.composition ? (
                    <span className="rounded-[var(--radius-xs)] border border-[var(--hairline)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                      {focusedSlice.composition}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setFocusedSlice(null)}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  收起 <X className="h-3 w-3" />
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-5">
                {focusedHistory.map((h) => (
                  <div
                    key={h.label}
                    className="rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="font-mono-code text-[11px] text-[var(--text-muted)]">
                      {h.label}
                    </div>
                    <div className="num-tabular mt-0.5 font-semibold text-[var(--text-primary)]">
                      {formatCnAmount(h.value, 1)}
                    </div>
                    <div className="num-tabular text-[11px] text-[var(--text-secondary)]">
                      占比 {formatRatioPct(h.ratio, { decimals: 1 })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* 底部：偿债安全垫横向对比条 */}
          <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/40 px-4 py-3">
            <div className="mb-2 flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                {isBank ? "银行核心流动性监测（存贷比）" : "偿债安全垫（货币资金覆盖度）"}
              </span>
              <MetricHelpTip metricKey={isBank ? "loan_to_deposit" : "cash_to_short_debt"} />
            </div>
            {isBank ? (
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
                <span className="text-[var(--text-secondary)]">
                  存放央行现金：{formatCnAmount(bal.cash_and_equivalents)}
                </span>
                <span className="num-tabular font-semibold text-[var(--text-primary)]">
                  存贷比：{ldr !== null ? formatRatioPct(ldr, { decimals: 1 }) : "—"}
                </span>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <SafetyGaugeBar
                  title="现金 vs 短期有息负债"
                  leftLabel={`货币资金 ${formatCnAmount(cashVal, 1)}`}
                  rightLabel={
                    stDebtVal !== null && stDebtVal > 0
                      ? `短债 ${formatCnAmount(stDebtVal, 1)}`
                      : "无短期有息负债"
                  }
                  ratioText={cashToSt !== null ? `现金短债比 ${formatMultiple(cashToSt)}` : "安全"}
                  danger={cashToSt !== null && cashToSt < 1}
                  fillPct={
                    stDebtVal && stDebtVal > 0
                      ? Math.min(100, (cashVal / (cashVal + stDebtVal)) * 100)
                      : 100
                  }
                />
                <SafetyGaugeBar
                  title="现金 vs 总有息负债"
                  leftLabel={`货币资金 ${formatCnAmount(cashVal, 1)}`}
                  rightLabel={
                    ibDebtVal !== null && ibDebtVal > 0
                      ? `总有息债 ${formatCnAmount(ibDebtVal, 1)}`
                      : "零有息负债"
                  }
                  ratioText={
                    ibDebtVal !== null && ibDebtVal > 0
                      ? cashVal >= ibDebtVal
                        ? "净现金充裕"
                        : `覆盖 ${((cashVal / ibDebtVal) * 100).toFixed(0)}%`
                      : "无有息负债"
                  }
                  danger={ibDebtVal !== null && ibDebtVal > 0 && cashVal < ibDebtVal * 0.5}
                  fillPct={
                    ibDebtVal && ibDebtVal > 0
                      ? Math.min(100, (cashVal / (cashVal + ibDebtVal)) * 100)
                      : 100
                  }
                />
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-[var(--grid-gap)] lg:grid-cols-2">
          <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/30 p-3">
            <div className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
              资产构成历史演变（点击年份柱联动）
            </div>
            <div className="h-64 w-full">
              <EChartsCanvas option={assetHistOption} onChartClick={handleHistoryClick} />
            </div>
          </div>
          <div className="rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/30 p-3">
            <div className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
              负债与权益历史演变（点击年份柱联动）
            </div>
            <div className="h-64 w-full">
              <EChartsCanvas option={liabHistOption} onChartClick={handleHistoryClick} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
