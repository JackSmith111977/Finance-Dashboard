export type GlossaryCategory = "market" | "valuation" | "etf" | "technical" | "financials";

export interface GlossaryEntry {
  title: string;
  category: GlossaryCategory;
  /** 一句话大白话解读（新手秒懂） */
  plain: string;
  /** 数学或金融计算公式 */
  formula: string;
  /** MeowFin 实测口径与常见误区提示 */
  reference: string;
}

export interface GlossaryItem extends GlossaryEntry {
  key: string;
}

export const GLOSSARY_CATEGORY_META: Record<
  GlossaryCategory,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  market: {
    label: "行情盘面与盘口",
    shortLabel: "盘面",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  valuation: {
    label: "估值与统计分位",
    shortLabel: "估值",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  etf: {
    label: "ETF 与成分穿透",
    shortLabel: "ETF",
    badgeClass: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  },
  technical: {
    label: "技术指标与筹码",
    shortLabel: "技术",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  financials: {
    label: "财报五维与分红",
    shortLabel: "财报",
    badgeClass: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
};
