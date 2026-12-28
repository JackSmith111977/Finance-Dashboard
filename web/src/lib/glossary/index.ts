import { ETF_GLOSSARY } from "./etf";
import { FINANCIALS_GLOSSARY } from "./financials";
import { MARKET_GLOSSARY } from "./market";
import { TECHNICAL_GLOSSARY } from "./technical";
import {
  GLOSSARY_CATEGORY_META,
  type GlossaryCategory,
  type GlossaryEntry,
  type GlossaryItem,
} from "./types";
import { VALUATION_GLOSSARY } from "./valuation";

export { GLOSSARY_CATEGORY_META };
export type { GlossaryCategory, GlossaryEntry, GlossaryItem };

export const GLOSSARY_TERMS = {
  ...MARKET_GLOSSARY,
  ...VALUATION_GLOSSARY,
  ...ETF_GLOSSARY,
  ...TECHNICAL_GLOSSARY,
  ...FINANCIALS_GLOSSARY,
} as const satisfies Record<string, GlossaryEntry>;

export type GlossaryTermKey = keyof typeof GLOSSARY_TERMS;

export const GLOSSARY_LIST: GlossaryItem[] = (
  Object.entries(GLOSSARY_TERMS) as Array<[GlossaryTermKey, GlossaryEntry]>
).map(([key, entry]) => ({ key, ...entry }));

/**
 * 将自选观测表列 ID / 指标目录 ID 映射至对应的百科词条键（常识列如最新价/涨跌幅/成交额故意留空以保持界面克制）。
 */
export const WATCHLIST_METRIC_TO_GLOSSARY: Partial<Record<string, GlossaryTermKey>> = {
  pe_ttm: "pe_ttm",
  pe_ttm_pct_3y: "valuation_percentile",
  pe_ttm_pct_5y: "valuation_percentile",
  pe_ttm_pct_10y: "valuation_percentile",
  pe_ttm_pct_all: "valuation_percentile",
  pb_pct_5y: "pb",
  pb_pct_10y: "pb",
  dividend_yield_pct_5y: "dividend_yield_pct",
  pos_52w: "pos_52w",
  drawdown_52w_high: "drawdown_52w_high",
  mdd_1y: "mdd_1y",
  amplitude_1d: "amplitude",
  ma20_bias: "ma20_bias",
  buy_gap_pct: "target_price_gap",
  sell_gap_pct: "target_price_gap",
};
