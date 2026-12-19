"use client";

import { AlertTriangle, CheckCircle2, ChevronDown, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";

import { TopLoadingBar } from "@/components/ui/loading-feedback";
import type { FinancialMetricPointDTO, RiskFlagDTO } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { formatCnAmount, formatRatioPct, formatReportPeriodLabel, toFiniteNum } from "../format";
import {
  buildFactCheckSummary,
  computeSeriesMedian,
  extractExtraNum,
  formatMedianDiff,
} from "../insights";
import { InsightBanner, ObjectiveKpiTile } from "./financial-ui-primitives";

interface FinancialHealthCardProps {
  items: FinancialMetricPointDTO[];
  point: FinancialMetricPointDTO | null;
  reportTemplate: string;
  isRefreshing?: boolean;
}

const FLAG_STYLE: Record<RiskFlagDTO["level"], { pill: string; iconClass: string; badge: string }> =
  {
    DANGER: {
      pill: "border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15",
      iconClass: "text-rose-500",
      badge: "触发告警",
    },
    WARN: {
      pill: "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15",
      iconClass: "text-amber-500",
      badge: "区间偏离",
    },
    PASS: {
      pill: "border-emerald-500/30 bg-emerald-500/8 hover:bg-emerald-500/12",
      iconClass: "text-emerald-500",
      badge: "常规区间",
    },
  };

const DIMENSION_ANCHORS = [
  { id: "fin-dim-profitability", label: "① 盈利与回报" },
  { id: "fin-dim-growth", label: "② 成长动能" },
  { id: "fin-dim-cashflow", label: "③ 现金与质量" },
  { id: "fin-dim-balance", label: "④ 资产与偿债" },
  { id: "fin-dim-efficiency", label: "⑤ 营运效率" },
];

/**
 * 顶部客观快照、会计事实勾稽核查条与五维快捷锚点导航（移除主观总分与评级裁决）。
 */
export function FinancialHealthCard({
  items,
  point,
  reportTemplate,
  isRefreshing = false,
}: FinancialHealthCardProps) {
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);
  const flags = point?.risk_flags ?? [];
  const activeFlag = flags.find((f) => f.code === expandedCode) ?? null;
  const factSummary = useMemo(() => buildFactCheckSummary(point), [point]);
  const recent5 = useMemo(() => items.slice(-5), [items]);

  const roeMed = useMemo(
    () => computeSeriesMedian(recent5.map((p) => toFiniteNum(p.roe))),
    [recent5],
  );
  const gmMed = useMemo(
    () => computeSeriesMedian(recent5.map((p) => toFiniteNum(p.gross_margin))),
    [recent5],
  );
  const ocfMed = useMemo(
    () => computeSeriesMedian(recent5.map((p) => toFiniteNum(p.ocf_to_net_profit))),
    [recent5],
  );
  const dtaMed = useMemo(
    () => computeSeriesMedian(recent5.map((p) => toFiniteNum(p.debt_to_asset))),
    [recent5],
  );

  const netCash = extractExtraNum(point, "net_cash");
  const roa = extractExtraNum(point, "roa");
  const pnm = extractExtraNum(point, "parent_net_margin");
  const cti = extractExtraNum(point, "cost_to_income_ratio");

  const scrollToDim = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className="surface-card relative p-[var(--card-padding)]">
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            财务客观速览与勾稽核查
          </h3>
          <span className="font-mono-code text-xs text-[var(--text-muted)]">
            {formatReportPeriodLabel(point?.report_date, point?.report_type)} · v
            {point?.formula_version ?? 2}
          </span>
        </div>

        {/* 五维锚点快捷导航 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {DIMENSION_ANCHORS.map((anchor) => (
            <button
              key={anchor.id}
              type="button"
              onClick={() => scrollToDim(anchor.id)}
              className="rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
            >
              {anchor.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6 格核心客观快照（无主观总分，仅做自身历史纵向参照） */}
      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <ObjectiveKpiTile
          label="营业总收入"
          value={formatCnAmount(point?.revenue, 1)}
          sub={
            point?.revenue_yoy
              ? `同比 ${formatRatioPct(point.revenue_yoy, { signed: true, decimals: 1 })}`
              : "基准期缺失"
          }
        />
        <ObjectiveKpiTile
          label="归母净利润"
          value={formatCnAmount(point?.parent_net_profit, 1)}
          sub={
            point?.parent_net_profit_yoy
              ? `同比 ${formatRatioPct(point.parent_net_profit_yoy, { signed: true, decimals: 1 })}`
              : "基准期缺失"
          }
        />
        <ObjectiveKpiTile
          label="归母 ROE"
          metricKey="roe"
          value={formatRatioPct(point?.roe)}
          sub={
            formatMedianDiff(toFiniteNum(point?.roe), roeMed, "pct") ??
            (roa !== null ? `ROA ${formatRatioPct(roa)}` : null)
          }
        />
        {isFinancial ? (
          <ObjectiveKpiTile
            label="归母净利率"
            metricKey="parent_net_margin"
            value={pnm !== null ? formatRatioPct(pnm) : "—"}
            sub={
              reportTemplate === "BANK" && cti !== null
                ? `成本收入比 ${formatRatioPct(cti, { decimals: 1 })}`
                : roa !== null
                  ? `ROA ${formatRatioPct(roa)}`
                  : null
            }
          />
        ) : (
          <ObjectiveKpiTile
            label="毛利率"
            value={formatRatioPct(point?.gross_margin)}
            sub={
              formatMedianDiff(toFiniteNum(point?.gross_margin), gmMed, "pct") ??
              (pnm !== null ? `归母净利率 ${formatRatioPct(pnm, { decimals: 1 })}` : null)
            }
          />
        )}
        {isFinancial ? (
          <ObjectiveKpiTile
            label="ROA"
            metricKey="roa"
            value={roa !== null ? formatRatioPct(roa) : "—"}
            sub={
              point?.equity_multiplier
                ? `权益乘数 ${toFiniteNum(point.equity_multiplier)?.toFixed(2) ?? "—"}x`
                : null
            }
          />
        ) : (
          <ObjectiveKpiTile
            label="净现比"
            metricKey="ocf_ratio"
            value={
              toFiniteNum(point?.ocf_to_net_profit) !== null
                ? `${toFiniteNum(point?.ocf_to_net_profit)?.toFixed(2)}x`
                : "—"
            }
            sub={
              formatMedianDiff(toFiniteNum(point?.ocf_to_net_profit), ocfMed, "x") ??
              (point?.free_cash_flow ? `FCF ${formatCnAmount(point.free_cash_flow, 1)}` : null)
            }
          />
        )}
        <ObjectiveKpiTile
          label="资产负债率"
          value={formatRatioPct(point?.debt_to_asset, { decimals: 1 })}
          sub={
            !isFinancial && netCash !== null
              ? netCash >= 0
                ? `净现金 ${formatCnAmount(netCash, 1)}`
                : `净有息债 ${formatCnAmount(Math.abs(netCash), 1)}`
              : formatMedianDiff(toFiniteNum(point?.debt_to_asset), dtaMed, "pct")
          }
        />
      </div>

      {/* 会计事实勾稽核查摘要与明细胶囊 */}
      <InsightBanner insight={factSummary} className="mb-3" />

      {flags.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {flags.map((flag) => {
            const st = FLAG_STYLE[flag.level];
            const isExpanded = expandedCode === flag.code;
            return (
              <button
                key={flag.code}
                type="button"
                onClick={() => setExpandedCode(isExpanded ? null : flag.code)}
                className={cn(
                  "flex flex-col gap-1 rounded-[var(--radius-s)] border px-3 py-2 text-left text-xs transition-colors",
                  st.pill,
                  isExpanded && "ring-1 ring-[var(--accent)]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    {flag.level === "DANGER" ? (
                      <ShieldAlert className={cn("h-3.5 w-3.5 shrink-0", st.iconClass)} />
                    ) : flag.level === "WARN" ? (
                      <AlertTriangle className={cn("h-3.5 w-3.5 shrink-0", st.iconClass)} />
                    ) : (
                      <CheckCircle2 className={cn("h-3.5 w-3.5 shrink-0", st.iconClass)} />
                    )}
                    <span className="truncate">{flag.title}</span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform",
                      isExpanded && "rotate-180",
                    )}
                  />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="num-tabular font-medium text-[var(--text-primary)]">
                    {flag.value}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    参照 {flag.threshold}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      {activeFlag ? (
        <div className="mt-2.5 rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-3.5 py-2 text-xs">
          <div className="mb-0.5 flex flex-wrap items-center justify-between gap-2 font-medium text-[var(--text-primary)]">
            <span>
              {activeFlag.title}（{FLAG_STYLE[activeFlag.level].badge}）
            </span>
            <span className="num-tabular text-[var(--text-muted)]">
              实测 {activeFlag.value} ｜ 参照 {activeFlag.threshold}
            </span>
          </div>
          <p className="leading-relaxed text-[var(--text-secondary)]">{activeFlag.detail}</p>
        </div>
      ) : null}
    </section>
  );
}
