import { FINANCIALS_GLOSSARY } from "@/lib/glossary/financials";

export interface MetricGlossaryEntry {
  title: string;
  formula: string;
  reference: string;
  meaning: string;
}

export type FinancialGlossaryKey = keyof typeof FINANCIALS_GLOSSARY;

/**
 * 财报模块兼容适配层：统一复用全站词典 `@/lib/glossary/financials` 作为单一事实来源，
 * 避免多处维护重复的公式与口径文案。
 */
export const METRIC_GLOSSARY: Record<FinancialGlossaryKey, MetricGlossaryEntry> =
  Object.fromEntries(
    (
      Object.entries(FINANCIALS_GLOSSARY) as Array<
        [FinancialGlossaryKey, (typeof FINANCIALS_GLOSSARY)[FinancialGlossaryKey]]
      >
    ).map(([key, item]) => [
      key,
      {
        title: item.title,
        formula: item.formula,
        reference: item.reference,
        meaning: item.plain,
      },
    ]),
  ) as Record<FinancialGlossaryKey, MetricGlossaryEntry>;
