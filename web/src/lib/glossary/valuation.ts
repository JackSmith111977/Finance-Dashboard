import type { GlossaryEntry } from "./types";

export const VALUATION_GLOSSARY = {
  pe_ttm: {
    title: "滚动市盈率（PE-TTM）",
    category: "valuation",
    plain: "按当前市值买下公司，以最近 12 个月净利润推算需要多少年回本。",
    formula: "总市值 ÷ 最近 4 个季度归母净利润之和（TTM）",
    reference: "强周期股在景气顶点 PE 极低反而是陷阱；亏损股 PE 为负，失去估值比较意义。",
  },
  pb: {
    title: "市净率（PB）",
    category: "valuation",
    plain: "公司市值是账面净资产的多少倍，常用于银行、券商与重资产周期股。",
    formula: "总市值 ÷ 归属于母公司股东权益合计",
    reference: "PB 必须结合 ROE 一起看（PB ≈ ROE × PE），低 PB 若伴随极低 ROE 可能是价值陷阱。",
  },
  valuation_percentile: {
    title: "历史估值分位（3Y / 5Y / 10Y）",
    category: "valuation",
    plain: "当前估值在过去几年历史上处于什么高度，0% 最便宜、100% 最贵。",
    formula: "统计窗口内「历史估值 ≤ 当前估值」的交易日占比",
    reference:
      "MeowFin 统一采用 <20% 绿灯低估、20%~80% 适中、>80% 琥珀高估；亏损负 PE 不参与正值分位计算。",
  },
  valuation_band: {
    title: "低估 / 中位 / 高估分位线",
    category: "valuation",
    plain: "将历史估值排序后切出的 20%、50%、80% 三道参考水位线。",
    formula: "P20 = 第 20 百分位；P50 = 历史中位数；P80 = 第 80 百分位",
    reference:
      "基于自 2018 年起逐日估值样本绘制；若企业商业模式或增速已结构性变化，历史中枢需动态重估。",
  },
  pos_52w: {
    title: "52 周价位分位",
    category: "valuation",
    plain: "当前股价处在过去一年最低价到最高价区间的什么位置。",
    formula: "（当前价 − 52 周最低价）÷（52 周最高价 − 52 周最低价）× 100%",
    reference: "0% 代表创一年新低，100% 代表创一年新高；仅衡量相对价格位置，不代表基本面高低估。",
  },
  drawdown_52w_high: {
    title: "距 52 周高点回撤",
    category: "valuation",
    plain: "当前价格从过去一年最高点跌下来了多少幅度。",
    formula: "（当前价 − 52 周最高价）÷ 52 周最高价 × 100%",
    reference: "跌幅大并不自动意味着便宜，需结合基本面盈利预期是否同步下修判断。",
  },
  mdd_1y: {
    title: "近 1 年最大回撤（MDD）",
    category: "valuation",
    plain: "过去一年中，在任意高点买入并在随后低点卖出可能承受的最大账面亏损。",
    formula: "min_t（当前价 ÷ 此前历史最高价 − 1）",
    reference: "衡量下行尾部风险的核心指标；相同收益率下，最大回撤越小的标的持有体验越稳健。",
  },
  ma20_bias: {
    title: "MA20 乖离率",
    category: "valuation",
    plain: "当前股价偏离 20 日均线的百分比，反映短期是否涨太急或跌过头。",
    formula: "（当前收盘价 − 20 日均价）÷ 20 日均价 × 100%",
    reference: "正乖离过大容易触发获利回吐均值回归；单边主升或暴跌行情中乖离率可能持续钝化。",
  },
  target_price_gap: {
    title: "距目标买 / 卖价幅度",
    category: "valuation",
    plain: "当前现价距离你自己设定的理想买入价或卖出价还有多少空间。",
    formula: "（当前价 − 目标价）÷ 目标价 × 100%",
    reference: "距目标买价 ≤ 0% 表示已跌入或低于你的计划击球区，用于在自选表中提前排雷与纪律执行。",
  },
  dividend_yield_pct: {
    title: "股息率 5 年分位",
    category: "valuation",
    plain: "当前 TTM 股息率在近 5 年中的相对高低，越接近 100% 说明当前收息性价比越高。",
    formula: "近 5 年内「历史股息率 ≤ 当前股息率」的交易日占比",
    reference:
      "由分红事件按近 365 天除权滑窗反哺；高股息分位需排除业绩大幅滑坡导致分红不可持续的标的。",
  },
} satisfies Record<string, GlossaryEntry>;
