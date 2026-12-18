import type { FinancialMetricPointDTO } from "@/lib/api/client";

import { formatCnAmount, formatMultiple, formatRatioPct, toFiniteNum } from "./format";

export type InsightTone = "positive" | "neutral" | "warn" | "danger";

export interface InsightResult {
  tone: InsightTone;
  summary: string;
  tags: string[];
}

const DIM_LABELS: Record<string, string> = {
  profitability: "盈利能力",
  growth: "成长动能",
  cash_flow: "现金含金",
  solvency: "偿债安全",
  quality: "资产质量",
};

/**
 * 提炼 30 秒财务体检一句话结论。
 */
export function buildHealthInsight(point: FinancialMetricPointDTO | null): InsightResult {
  if (!point) {
    return { tone: "neutral", summary: "暂无足够财报数据完成综合诊断。", tags: [] };
  }
  const dims = point.health_dimensions;
  const flags = point.risk_flags ?? [];
  const dangerCount = flags.filter((f) => f.level === "DANGER").length;
  const warnCount = flags.filter((f) => f.level === "WARN").length;

  let tone: InsightTone = "positive";
  if (dangerCount > 0 || (point.health_score ?? 100) < 50) tone = "danger";
  else if (warnCount > 0 || (point.health_score ?? 100) < 75) tone = "warn";

  const tags: string[] = [];
  if (dims) {
    const entries = Object.entries(dims).map(([k, v]) => ({ label: DIM_LABELS[k] ?? k, score: v }));
    entries.sort((a, b) => b.score - a.score);
    const best = entries[0];
    const worst = entries[entries.length - 1];
    tags.push(`强项：${best.label} ${best.score}`);
    if (worst.score < 70) tags.push(`短板：${worst.label} ${worst.score}`);
  }
  tags.push(
    dangerCount > 0
      ? `${dangerCount} 项高危预警`
      : warnCount > 0
        ? `${warnCount} 项需留意`
        : "0 项异常红旗",
  );

  const summary =
    dangerCount > 0
      ? `发现 ${dangerCount} 项高危排雷信号，请优先展开下方红灯明细核查风险来源。`
      : warnCount > 0
        ? `整体基本面尚可，但存在 ${warnCount} 项财务结构提示项，建议结合同行水平评估。`
        : "五大财务维度均衡稳健，现金流与资产质量未见明显瑕疵。";

  return { tone, summary, tags };
}

/**
 * 提炼规模与成长趋势一句话结论。
 */
export function buildProfitInsight(
  items: FinancialMetricPointDTO[],
  activePoint: FinancialMetricPointDTO | null,
): InsightResult {
  if (!items.length || !activePoint) {
    return { tone: "neutral", summary: "暂无多期营收与利润趋势样本。", tags: [] };
  }
  let streak = 0;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const yoy = toFiniteNum(items[i].revenue_yoy);
    if (yoy !== null && yoy > 0) streak += 1;
    else break;
  }

  const revYoy = toFiniteNum(activePoint.revenue_yoy);
  const npYoy = toFiniteNum(activePoint.parent_net_profit_yoy);
  const np = toFiniteNum(activePoint.parent_net_profit);
  const ded = toFiniteNum(activePoint.deducted_net_profit);
  const purity = np && np > 0 && ded !== null ? ded / np : null;

  const tags: string[] = [];
  if (streak >= 2) tags.push(`连续 ${streak} 期营收正增长`);
  if (purity !== null) tags.push(`扣非纯度 ${(purity * 100).toFixed(1)}%`);

  let tone: InsightTone = "neutral";
  if (revYoy !== null && npYoy !== null) {
    if (revYoy > 0.1 && npYoy > 0.1) tone = "positive";
    else if (revYoy < 0 && npYoy < 0) tone = "danger";
    else if (npYoy < 0 || revYoy < 0) tone = "warn";
  }

  const revText =
    revYoy !== null
      ? `营收同比 ${formatRatioPct(revYoy, { signed: true, decimals: 1 })}`
      : "营收基准缺失";
  const npText =
    npYoy !== null
      ? `归母净利同比 ${formatRatioPct(npYoy, { signed: true, decimals: 1 })}`
      : "净利增速待补";
  const purityText =
    purity === null ? "" : purity >= 0.85 ? "，核心主业盈利纯度高。" : "，需留意非经常性损益波动。";

  return { tone, summary: `当前选中期 ${revText}、${npText}${purityText}`, tags };
}

/**
 * 提炼利润流向桑基图结论（留存效率与最大流出项）。
 */
export function buildSankeyInsight(activePoint: FinancialMetricPointDTO | null): InsightResult {
  const rev = toFiniteNum(activePoint?.revenue);
  const links = activePoint?.sankey?.links ?? [];
  if (!rev || rev <= 0 || links.length === 0) {
    return { tone: "neutral", summary: "缺少利润表细项，暂无法归因收入流向比例。", tags: [] };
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
  if (keepPct !== null) tags.push(`每 100 元留存 ${keepPct.toFixed(1)} 元`);
  if (topOut) tags.push(`最大流出：${topOut.name} ${((topOut.val / rev) * 100).toFixed(1)}%`);

  const tone: InsightTone =
    keepPct === null ? "neutral" : keepPct >= 18 ? "positive" : keepPct >= 5 ? "neutral" : "warn";

  return {
    tone,
    summary:
      keepPct !== null && topOut
        ? `每 100 元营业收入最终转化为 ${keepPct.toFixed(1)} 元净利润，最大成本支出项为「${topOut.name}」。`
        : "可通过悬停节点查看各环节金额及占营业收入比重。",
    tags,
  };
}

/**
 * 提炼资产负债结构与杠杆健康度结论。
 */
export function buildBalanceInsight(
  activePoint: FinancialMetricPointDTO | null,
  reportTemplate: string,
): InsightResult {
  const bal = activePoint?.balance_structure;
  if (!bal) {
    return { tone: "neutral", summary: "暂无资产负债构成快照。", tags: [] };
  }

  if (reportTemplate === "BANK") {
    const ldr = toFiniteNum(
      activePoint?.extra_metrics?.loan_to_deposit_ratio as string | undefined,
    );
    const tone: InsightTone = ldr !== null && ldr <= 0.85 ? "positive" : "neutral";
    return {
      tone,
      summary: `商业银行以吸收存款与发放贷款为核心驱动，总资产 ${formatCnAmount(bal.total_assets, 1)}。`,
      tags: ldr !== null ? [`存贷比 ${formatRatioPct(ldr, { decimals: 1 })}`] : [],
    };
  }

  const totA = toFiniteNum(bal.total_assets) ?? 0;
  const cash = toFiniteNum(bal.cash_and_equivalents) ?? 0;
  const ibDebt = toFiniteNum(bal.interest_bearing_debt) ?? 0;
  const stDebt = toFiniteNum(bal.short_term_debt) ?? 0;
  const cashShare = totA > 0 ? cash / totA : 0;
  const ibShare = totA > 0 ? ibDebt / totA : 0;
  const cashToSt = toFiniteNum(bal.cash_to_short_debt);

  const tags: string[] = [
    `货币资金占资产 ${(cashShare * 100).toFixed(1)}%`,
    `有息负债率 ${(ibShare * 100).toFixed(1)}%`,
  ];

  let tone: InsightTone = "positive";
  if (cashToSt !== null && cashToSt < 1) tone = "danger";
  else if (ibShare >= 0.35 || (cashToSt !== null && cashToSt < 1.2)) tone = "warn";

  const debtDesc =
    ibShare < 0.08
      ? "几乎无有息借款，负债以经营性无息占款为主"
      : ibShare >= 0.35
        ? "有息负债占比较高，需持续追踪偿债成本"
        : "有息与经营性无息负债配比处于稳健区间";

  const cashDesc =
    stDebt <= 0
      ? "无短期刚性债务压力"
      : cash >= ibDebt
        ? `货币资金完全覆盖全部有息债（短债比 ${formatMultiple(cashToSt)}）`
        : cashToSt !== null && cashToSt < 1
          ? `货币资金不足以覆盖短期有息负债（仅 ${formatMultiple(cashToSt)}）`
          : `现金短债比 ${formatMultiple(cashToSt)}，短期兑付有保障`;

  return { tone, summary: `${debtDesc}；${cashDesc}。`, tags };
}

/**
 * 提炼盈利含金量与杜邦 ROE 驱动力结论。
 */
export function buildQualityDupontInsight(
  items: FinancialMetricPointDTO[],
  activePoint: FinancialMetricPointDTO | null,
  reportTemplate: string,
): { quality: InsightResult; dupont: InsightResult } {
  const empty: InsightResult = { tone: "neutral", summary: "暂无样本数据。", tags: [] };
  if (!activePoint) return { quality: empty, dupont: empty };

  const isFinancial = ["BANK", "SECURITIES", "INSURANCE"].includes(reportTemplate);
  const ocfRatio = toFiniteNum(activePoint.ocf_to_net_profit);
  const fcf = toFiniteNum(activePoint.free_cash_flow);

  let quality: InsightResult;
  if (isFinancial) {
    const cti = toFiniteNum(activePoint.extra_metrics?.cost_to_income_ratio as string | undefined);
    quality = {
      tone: cti !== null && cti <= 0.35 ? "positive" : "neutral",
      summary:
        cti !== null
          ? `当前成本收入比 ${formatRatioPct(cti)}，费用集约控制${cti <= 0.35 ? "优秀" : "平稳"}。`
          : "跟踪银行 ROE 与净利率趋势。",
      tags: cti !== null ? [`成本收入比 ${formatRatioPct(cti, { decimals: 1 })}`] : [],
    };
  } else {
    const tone: InsightTone =
      ocfRatio === null
        ? "neutral"
        : ocfRatio >= 1
          ? "positive"
          : ocfRatio >= 0.8
            ? "neutral"
            : "warn";
    quality = {
      tone,
      summary:
        ocfRatio === null
          ? "亏损期或现金流样本缺失，暂无法计算净现比。"
          : ocfRatio >= 1
            ? `净现比 ${ocfRatio.toFixed(2)}x，利润全部转为真实经营现金回流。`
            : `净现比 ${ocfRatio.toFixed(2)}x，部分利润沉淀在应收或存货环节。`,
      tags: [
        ...(ocfRatio !== null ? [`净现比 ${ocfRatio.toFixed(2)}x`] : []),
        ...(fcf !== null ? [`FCF ${formatCnAmount(fcf, 1)}`] : []),
      ],
    };
  }

  const roe = toFiniteNum(activePoint.roe);
  const netMargin = toFiniteNum(activePoint.net_margin);
  const turnover = toFiniteNum(activePoint.asset_turnover);
  const em = toFiniteNum(activePoint.equity_multiplier);

  const idx = items.findIndex((p) => p.report_date === activePoint.report_date);
  const prev = idx > 0 ? items[idx - 1] : null;
  const roeDiff =
    roe !== null && prev && toFiniteNum(prev.roe) !== null
      ? roe - (toFiniteNum(prev.roe) ?? 0)
      : null;

  let driver = "均衡模型";
  if (isFinancial || (em !== null && em >= 3.5)) driver = "高杠杆金融属性驱动";
  else if (netMargin !== null && netMargin >= 0.2) driver = "高净利率护城河驱动";
  else if (turnover !== null && turnover >= 1.0) driver = "高资产周转率驱动";

  const dupontTone: InsightTone =
    roe === null ? "neutral" : roe >= 0.15 ? "positive" : roe > 0 ? "neutral" : "danger";
  const diffStr =
    roeDiff !== null
      ? `（较上期 ${roeDiff * 100 >= 0 ? "+" : ""}${(roeDiff * 100).toFixed(2)}pct）`
      : "";

  const dupont: InsightResult = {
    tone: dupontTone,
    summary:
      roe !== null
        ? `当前 ROE ${formatRatioPct(roe)}${diffStr}，呈典型「${driver}」。`
        : "归母净资产或利润不足，暂无法拆分杜邦 ROE。",
    tags: [driver, ...(em !== null ? [`杠杆 ${em.toFixed(2)}x`] : [])],
  };

  return { quality, dupont };
}
