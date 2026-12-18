"use client";

import { Download, Search } from "lucide-react";
import { useMemo, useState } from "react";

import { InlineSpinner, TopLoadingBar } from "@/components/ui/loading-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { FinancialStatementsResponse } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { formatCnAmount, formatRatioPct, formatReportPeriodLabel, toFiniteNum } from "../format";
import { FinancialStatementsSkeleton } from "./financial-skeleton";

interface FinancialStatementsTableProps {
  data: FinancialStatementsResponse | undefined;
  isLoading: boolean;
  isRefreshing?: boolean;
  isSyncingFull: boolean;
  statementType: "INCOME_STATEMENT" | "BALANCE_SHEET" | "CASH_FLOW";
  view: "CUMULATIVE" | "SINGLE_Q";
  onChangeStatementType: (next: "INCOME_STATEMENT" | "BALANCE_SHEET" | "CASH_FLOW") => void;
  onChangeView: (next: "CUMULATIVE" | "SINGLE_Q") => void;
  onTriggerFullHistory: () => void;
}

/**
 * 原始三大财务报表钻取表格（全站 Studio Minimal .surface-card、--up/--down 语义色与统一骨架屏）。
 */
export function FinancialStatementsTable({
  data,
  isLoading,
  isRefreshing = false,
  isSyncingFull,
  statementType,
  view,
  onChangeStatementType,
  onChangeView,
  onTriggerFullHistory,
}: FinancialStatementsTableProps) {
  const [keyword, setKeyword] = useState("");

  const periods = data?.periods ?? [];
  const rows = useMemo(() => data?.rows ?? [], [data?.rows]);

  const filteredRows = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.key.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q),
    );
  }, [keyword, rows]);

  return (
    <section className="surface-card relative p-[var(--card-padding)]">
      <TopLoadingBar active={isRefreshing} />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            value={statementType}
            onChange={onChangeStatementType}
            options={[
              { value: "INCOME_STATEMENT", label: "利润表" },
              { value: "BALANCE_SHEET", label: "资产负债表" },
              { value: "CASH_FLOW", label: "现金流量表" },
            ]}
          />
          {statementType !== "BALANCE_SHEET" ? (
            <SegmentedControl
              size="sm"
              value={view}
              onChange={onChangeView}
              options={[
                { value: "CUMULATIVE", label: "原始累计" },
                { value: "SINGLE_Q", label: "单季拆分" },
              ]}
            />
          ) : null}
        </div>

        <label className="relative flex w-full items-center sm:w-64">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索科目名 / 分组 / Key..."
            className="w-full rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)]/60 py-1.5 pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>
      </div>

      {isLoading ? (
        <FinancialStatementsSkeleton />
      ) : filteredRows.length === 0 || periods.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-[var(--radius-card)] border border-dashed border-[var(--hairline)] text-xs text-[var(--text-muted)]">
          暂无匹配的报表科目数据
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-[var(--hairline)]">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[var(--hairline)] bg-[var(--surface-muted)]/70">
                <th className="sticky left-0 z-10 min-w-[220px] border-r border-[var(--hairline)] bg-[var(--surface-muted)] px-3 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)]">
                  报表科目（基准单位：元）
                </th>
                {periods.map((p) => (
                  <th
                    key={p.report_date}
                    className="min-w-[132px] px-3 py-2.5 text-right text-xs font-semibold text-[var(--text-primary)]"
                  >
                    <div>{formatReportPeriodLabel(p.report_date, p.report_type)}</div>
                    <div className="font-mono-code text-[10px] font-normal text-[var(--text-muted)]">
                      {p.announce_date ? `披露 ${p.announce_date}` : p.report_date}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hairline)]">
              {filteredRows.map((row) => {
                const isEps = row.key.endsWith("_eps");
                return (
                  <tr
                    key={row.key}
                    style={{ transitionDuration: "var(--duration-fast)" }}
                    className={cn(
                      "transition-colors hover:bg-[var(--surface-muted)]/35",
                      row.is_highlight && "bg-[var(--surface-muted)]/20",
                    )}
                  >
                    <td
                      className={cn(
                        "sticky left-0 z-10 border-r border-[var(--hairline)] bg-[var(--surface)] px-3 py-2",
                        row.is_highlight
                          ? "font-semibold text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)]",
                      )}
                    >
                      <div style={{ paddingLeft: `${row.depth * 14}px` }}>
                        <span>{row.label}</span>
                        <span className="ml-2 text-[11px] font-normal text-[var(--text-muted)]">
                          {row.group}
                        </span>
                      </div>
                    </td>
                    {periods.map((p) => {
                      const val = row.values?.[p.report_date];
                      const yoy = row.yoy_values?.[p.report_date];
                      const yoyNum = toFiniteNum(yoy);
                      const valNum = toFiniteNum(val);

                      return (
                        <td key={p.report_date} className="px-3 py-2 text-right align-top">
                          <div className="num-tabular font-medium text-[var(--text-primary)]">
                            {valNum === null
                              ? "—"
                              : isEps
                                ? `${valNum.toFixed(2)} 元`
                                : formatCnAmount(val)}
                          </div>
                          {yoyNum !== null ? (
                            <div
                              className={cn(
                                "num-tabular mt-0.5 text-[11px]",
                                yoyNum > 0
                                  ? "text-[var(--up)]"
                                  : yoyNum < 0
                                    ? "text-[var(--down)]"
                                    : "text-[var(--text-muted)]",
                              )}
                            >
                              同比 {formatRatioPct(yoy, { signed: true, decimals: 1 })}
                            </div>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data?.has_more_history ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-s)] border border-dashed border-[var(--hairline)] bg-[var(--surface-muted)]/30 px-4 py-2.5 text-xs">
          <span className="text-[var(--text-secondary)]">
            当前默认展示近 8 年财报，如需追溯上市以来的早期财报可按需拉取全历史。
          </span>
          <button
            type="button"
            disabled={isSyncingFull}
            onClick={onTriggerFullHistory}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1.5 font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
          >
            {isSyncingFull ? <InlineSpinner /> : <Download className="h-3.5 w-3.5" />}
            拉取全部上市历史
          </button>
        </div>
      ) : null}
    </section>
  );
}
