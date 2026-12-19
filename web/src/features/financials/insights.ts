import type { FinancialMetricPointDTO } from "@/lib/api/client";

import { formatCnAmount, formatMultiple, formatRatioPct, toFiniteNum } from "./format";

export type InsightTone = "positive" | "neutral" | "warn" | "danger";

export interface InsightResult {
  tone: InsightTone;
  summary: string;
  tags: string[];
}

/** 从 extra_metrics 安全读取数值。 */
export function extractExtraNum(
  point: FinancialMetricPointDTO | null | undefined,
  key: string,
): number | null {
  if (!point?.extra_metrics) return null;
  const raw = point.extra_metrics[key];
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") return toFiniteNum(raw);
  return null;
}

/** 计算给定数字序列中位数（用于自身历史纵向参照）。 */
export function computeSeriesMedian(values: (number | null | undefined)[]): number | null {
  const valid = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (valid.length < 2) return null;
  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** 生成较自身近 5 期中位数的客观偏离文案。 */
export function formatMedianDiff(
  curr: number | null,
  median: number | null,
  unit: "pct" | "x" | "days",
): string | null {
  if (curr === null || median === null) return null;
  const diff = curr - median;
  const sign = diff > 0 ? "+" : "";
  if (unit === "pct") return `较近5期中位 ${sign}${(diff * 100).toFixed(1)}pct`;
  if (unit === "days") return `较近5期中位 ${sign}${diff.toFixed(1)}天`;
  return `较近5期中位 ${sign}${diff.toFixed(2)}x`;
}

/** 提炼顶部会计事实核查摘要（客观计数，不做主观总分裁决）。 */
export function buildFactCheckSummary(point: FinancialMetricPointDTO | null): InsightResult {
  if (!point) {
    return { tone: "neutral", summary: "暂无足够财报样本进行勾稽核查。", tags: [] };
  }
  const flags = point.risk_flags ?? [];
  const dangerCount = flags.filter((f) => f.level === "DANGER").length;
  const warnCount = flags.filter((f) => f.level === "WARN").length;
  const passCount = flags.filter((f) => f.level === "PASS").length;

  const tone: InsightTone = dangerCount > 0 ? "danger" : warnCount > 0 ? "warn" : "positive";
  const tags = [`${passCount} 项达标`, `${warnCount} 项偏离`, `${dangerCount} 项触发告警`];
  const summary =
    dangerCount > 0
      ? `当期有 ${dangerCount} 项会计事实触发阈值告警，${warnCount} 项处于偏离区间；点击卡片查看实测值与计算公式。`
      : warnCount > 0
        ? `当期无触发硬告警项，有 ${warnCount} 项指标偏离参考区间；请结合行业特性与历史趋势自行研判。`
        : `已核查的 ${flags.length} 项客观会计勾稽与流动性指标均在常规参考区间内。`;

  return { tone, summary, tags };
}

/** 提炼利润流向桑基图客观分布说明。 */
export function buildSankeyInsight(activePoint: FinancialMetricPointDTO | null): InsightResult {
  const rev = toFiniteNum(activePoint?.revenue);
  const links = activePoint?.sankey?.links ?? [];
  if (!rev || rev <= 0 || links.length === 0) {
    return { tone: "neutral", summary: "缺少利润表细项，暂无法拆解收入流向比例。", tags: [] };
  }
  const profitLink = links.find((l) => l.target === "归母净利润" || l.target === "净利润");
  const profitVal = toFiniteNum(profitLink?.value);
  const keepPct = profitVal !== null ? (profitVal / rev) * 100 : null;
  const outflows = links
    .filter(
      (l) => !["毛利池", "营业总收入", "归母净利润", "少数股东损益", "净利润"].includes(l.target),
    )
    .map((l) => ({ name: l.target, val: toFiniteNum(l.value) ?? 0 }))
    .sort((a, b) => b.val - a.val);
  const topOut = outflows[0];
  const tags: string[] = [];
  if (keepPct !== null) tags.push(`每100元留存 ${keepPct.toFixed(1)}元`);
  if (topOut) tags.push(`最大去向：${topOut.name} ${((topOut.val / rev) * 100).toFixed(1)}%`);

  return {
    tone: "neutral",
    summary:
      keepPct !== null && topOut
        ? `每 100 元营业收入中，${keepPct.toFixed(1)} 元转化为净利润；最大支出节点为「${topOut.name}」（${((topOut.val / rev) * 100).toFixed(1)}%）。`
        : "悬停节点或流带查看金额与占营业收入比例。",
    tags,
  };
}

/** 提炼盈利与杜邦三因子客观变动归因。 */
export function buildDupontInsight(
  items: FinancialMetricPointDTO[],
  activePoint: FinancialMetricPointDTO | null,
): InsightResult {
  if (!activePoint) return { tone: "neutral", summary: "暂无样本数据。", tags: [] };
  const roe = toFiniteNum(activePoint.roe);
  const pnm = extractExtraNum(activePoint, "parent_net_margin");
  const at = toFiniteNum(activePoint.asset_turnover);
  const em = toFiniteNum(activePoint.equity_multiplier);
  const idx = items.findIndex((p) => p.report_date === activePoint.report_date);
  const prev = idx > 0 ? items[idx - 1] : null;
  const prevRoe = toFiniteNum(prev?.roe);
  const diffStr =
    roe !== null && prevRoe !== null
      ? `（较上期 ${roe - prevRoe >= 0 ? "+" : ""}${((roe - prevRoe) * 100).toFixed(2)}pct）`
      : "";
  const closed =
    roe !== null && pnm !== null && at !== null && em !== null
      ? `归母净利率 ${(pnm * 100).toFixed(2)}% × 周转 ${at.toFixed(2)}x × 乘数 ${em.toFixed(2)}x = ${(pnm * at * em * 100).toFixed(2)}%`
      : null;

  return {
    tone: "neutral",
    summary:
      roe !== null
        ? `当期归母 ROE 为 ${formatRatioPct(roe)}${diffStr}。`
        : "当期或期初归母净资产 <= 0，已拦截跨零失真 ROE。",
    tags: closed ? [closed] : em !== null ? [`权益乘数 ${em.toFixed(2)}x`] : [],
  };
}

/** 提炼成长动能客观增速与剪刀差事实。 */
export function buildGrowthInsight(
  items: FinancialMetricPointDTO[],
  activePoint: FinancialMetricPointDTO | null,
): InsightResult {
  if (!items.length || !activePoint) {
    return { tone: "neutral", summary: "暂无多期营收与利润趋势样本。", tags: [] };
  }
  const revYoy = toFiniteNum(activePoint.revenue_yoy);
  const npYoy = toFiniteNum(activePoint.parent_net_profit_yoy);
  const dedRatio = extractExtraNum(activePoint, "deducted_to_parent_ratio");
  const cagrRev = extractExtraNum(activePoint, "revenue_cagr_3y");
  const tags: string[] = [];
  if (cagrRev !== null)
    tags.push(`3年营收CAGR ${formatRatioPct(cagrRev, { signed: true, decimals: 1 })}`);
  if (dedRatio !== null) tags.push(`扣非/归母 ${(dedRatio * 100).toFixed(1)}%`);

  const gapText =
    revYoy !== null && npYoy !== null
      ? `净利与营收增速差 ${npYoy - revYoy >= 0 ? "+" : ""}${((npYoy - revYoy) * 100).toFixed(1)}pct`
      : "";

  return {
    tone: "neutral",
    summary: `选中期营收同比 ${revYoy !== null ? formatRatioPct(revYoy, { signed: true, decimals: 1 }) : "—"}，归母净利同比 ${npYoy !== null ? formatRatioPct(npYoy, { signed: true, decimals: 1 }) : "—"}${gapText ? `（${gapText}）` : ""}。`,
    tags,
  };
}

/** 提炼现金流与应计质量客观事实。 */
export function buildCashflowInsight(
  activePoint: FinancialMetricPointDTO | null,
  reportTemplate: string,
): InsightResult {
  if (!activePoint) return { tone: "neutral", summary: "暂无现金流样本。", tags: [] };
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);
  if (isFinancial) {
    const cti = extractExtraNum(activePoint, "cost_to_income_ratio");
    return {
      tone: "neutral",
      summary: `金融企业现金流受存放/吸储科目波动影响较大，当前成本收入比 ${cti !== null ? formatRatioPct(cti) : "—"}。`,
      tags: cti !== null ? [`成本收入比 ${formatRatioPct(cti, { decimals: 1 })}`] : [],
    };
  }
  const ocfRatio = toFiniteNum(activePoint.ocf_to_net_profit);
  const sloan = extractExtraNum(activePoint, "sloan_accrual_ratio");
  const cashToRev = extractExtraNum(activePoint, "cash_to_revenue");
  const tags: string[] = [];
  if (ocfRatio !== null) tags.push(`净现比 ${ocfRatio.toFixed(2)}x`);
  if (cashToRev !== null) tags.push(`收现比 ${cashToRev.toFixed(2)}x`);
  if (sloan !== null) tags.push(`Sloan应计 ${(sloan * 100).toFixed(2)}%`);

  return {
    tone: "neutral",
    summary:
      ocfRatio !== null
        ? `当期经营现金流为净利润的 ${ocfRatio.toFixed(2)} 倍${sloan !== null ? `，应计比率 ${(sloan * 100).toFixed(2)}%` : ""}。`
        : "当期亏损或缺少经营现金流数据，净现比不适用。",
    tags,
  };
}

/** 提炼资产负债结构客观事实。 */
export function buildBalanceInsight(
  activePoint: FinancialMetricPointDTO | null,
  reportTemplate: string,
): InsightResult {
  const bal = activePoint?.balance_structure;
  if (!bal) return { tone: "neutral", summary: "暂无资产负债构成快照。", tags: [] };
  if (reportTemplate === "BANK") {
    const ldr = extractExtraNum(activePoint, "loan_to_deposit_ratio");
    return {
      tone: "neutral",
      summary: `总资产 ${formatCnAmount(bal.total_assets, 1)}，资产负债率 ${formatRatioPct(bal.debt_to_asset, { decimals: 1 })}。`,
      tags: ldr !== null ? [`存贷比 ${formatRatioPct(ldr, { decimals: 1 })}`] : [],
    };
  }
  const netCash = extractExtraNum(activePoint, "net_cash");
  const ibRatio = extractExtraNum(activePoint, "interest_bearing_debt_ratio");
  const cashToSt = toFiniteNum(bal.cash_to_short_debt);
  const tags: string[] = [];
  if (ibRatio !== null) tags.push(`有息负债率 ${(ibRatio * 100).toFixed(1)}%`);
  if (netCash !== null) {
    tags.push(
      netCash >= 0
        ? `净现金 ${formatCnAmount(netCash, 1)}`
        : `净有息债 ${formatCnAmount(Math.abs(netCash), 1)}`,
    );
  }
  const tone: InsightTone = cashToSt !== null && cashToSt < 1 ? "warn" : "neutral";
  return {
    tone,
    summary: `总资产 ${formatCnAmount(bal.total_assets, 1)}，资产负债率 ${formatRatioPct(bal.debt_to_asset, { decimals: 1 })}；${
      cashToSt !== null
        ? `货币资金对短期有息债覆盖 ${formatMultiple(cashToSt)}。`
        : "当期无短期有息债务余额。"
    }`,
    tags,
  };
}

/** 提炼营运效率与上下游占款客观事实。 */
export function buildEfficiencyInsight(
  activePoint: FinancialMetricPointDTO | null,
  reportTemplate: string,
): InsightResult {
  if (!activePoint) return { tone: "neutral", summary: "暂无营运效率数据。", tags: [] };
  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);
  if (isFinancial) {
    const nii = extractExtraNum(activePoint, "net_interest_income_ratio");
    const nonIi = extractExtraNum(activePoint, "non_interest_income_ratio");
    const cti = extractExtraNum(activePoint, "cost_to_income_ratio");
    return {
      tone: "neutral",
      summary: `利息净收入占比 ${nii !== null ? formatRatioPct(nii, { decimals: 1 }) : "—"}，非息收入占比 ${nonIi !== null ? formatRatioPct(nonIi, { decimals: 1 }) : "—"}。`,
      tags: cti !== null ? [`成本收入比 ${formatRatioPct(cti, { decimals: 1 })}`] : [],
    };
  }
  const dio = extractExtraNum(activePoint, "inventory_turnover_days");
  const dso = extractExtraNum(activePoint, "receivable_turnover_days");
  const dpo = extractExtraNum(activePoint, "payable_turnover_days");
  const ccc = extractExtraNum(activePoint, "cash_conversion_cycle");
  const tags: string[] = [];
  if (dio !== null) tags.push(`存货 ${dio.toFixed(1)}天`);
  if (dso !== null) tags.push(`应收 ${dso.toFixed(1)}天`);
  if (dpo !== null) tags.push(`应付 ${dpo.toFixed(1)}天`);

  return {
    tone: "neutral",
    summary:
      ccc !== null
        ? `现金转换周期（DIO+DSO−DPO）为 ${ccc.toFixed(1)} 天（${ccc < 0 ? "净占用上下游无息资金" : "净占用自有营运资金"}）。`
        : "部分周转明细科目缺失，展示可用单因子周转天数。",
    tags,
  };
}
