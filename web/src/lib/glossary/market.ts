import type { GlossaryEntry } from "./types";

export const MARKET_GLOSSARY = {
  volume_ratio: {
    title: "量比",
    category: "market",
    plain: "衡量当下成交活跃度相比最近 5 个交易日是放量还是缩量。",
    formula: "当日累计成交量 ÷（过去 5 日每分钟均量 × 当日已开市分钟数）",
    reference: "1.0 为常态线；>2.0 表示显著放量，但放量既可能是突破买盘也可能是高位出货。",
  },
  amplitude: {
    title: "当日振幅",
    category: "market",
    plain: "反映标的当日最高价与最低价之间的波动剧烈程度。",
    formula: "（当日最高价 − 当日最低价）÷ 昨日收盘价 × 100%",
    reference: "高振幅常伴随多空激烈分歧或消息刺激，宜结合成交量与收影线形态判断。",
  },
  turnover_rate: {
    title: "换手率",
    category: "market",
    plain: "当天流通筹码转手的比例，越高说明资金博弈越激烈。",
    formula: "当日成交股数 ÷ 流通总股本 × 100%",
    reference: "大盘蓝筹常态 0.5%~2%，小盘题材股可达 10% 以上；高位巨量换手需警惕派发。",
  },
  market_cap: {
    title: "总市值 / 流通市值",
    category: "market",
    plain: "按当前股价买下整家公司（或全部可流通股份）所需的总金额。",
    formula: "总市值 = 当前价 × 总股本；流通市值 = 当前价 × 流通股本",
    reference: "总市值看公司体量，流通市值决定实际市场承接力与限售解禁潜在压力。",
  },
  bid_ask_ratio: {
    title: "委比",
    category: "market",
    plain: "衡量五档买卖挂单力量的即时相对强弱，范围 -100% ~ +100%。",
    formula: "（买一至买五委买总量 − 卖一至卖五委卖总量）÷ 买卖总量之和 × 100%",
    reference: "挂单可随时撤单，主力常通过大额托单/压单制造假象，切忌单凭委比追涨杀跌。",
  },
  bid_ask_diff: {
    title: "委差",
    category: "market",
    plain: "五档委买挂单手数与委卖挂单手数的直接差值。",
    formula: "委买五档总手数 − 委卖五档总手数",
    reference: "正值表示买盘挂单更厚，负值表示卖盘挂单更厚；仅反映瞬时挂单而非真实成交。",
  },
  outer_inner_vol: {
    title: "外盘 / 内盘",
    category: "market",
    plain: "外盘是主动按卖价买入的成交量，内盘是主动按买价卖出的成交量。",
    formula: "外盘 = 以卖一及以上成交手数；内盘 = 以买一及以下成交手数",
    reference: "外盘大于内盘通常代表买方更急切；但主力对倒也能扭曲外内盘，需结合价位观察。",
  },
  adjust_mode: {
    title: "前复权 / 后复权 / 不复权",
    category: "market",
    plain: "消除分红派息、送转股造成的股价跳空缺口，还原真实涨跌走势。",
    formula: "前复权锚定最新价调整历史；后复权锚定上市初价向上累乘复权因子",
    reference: "MeowFin 遵循看图默认前复权、区间收益与回测用后复权、录入买卖记录用未复权成交价。",
  },
  log_scale: {
    title: "对数坐标（Log Scale）",
    category: "market",
    plain: "纵轴按相同涨跌百分比占据相同高度，适合观察跨多年的翻倍行情。",
    formula: "Y 轴按 ln(Price) 等距映射，10→20 元与 100→200 元高度相同（均 +100%）",
    reference: "长周期看盘时普通线性坐标会压缩早期波动，切换对数坐标可更客观评估历史趋势。",
  },
  market_breadth: {
    title: "市场温度（涨平跌宽度）",
    category: "market",
    plain: "统计全市场上涨、下跌与涨跌停家数分布，还原真实的赚钱效应。",
    formula: "全 A 股按涨停 / 上涨 / 平盘 / 下跌 / 跌停五档统计占比",
    reference:
      "有时大盘指数靠权重股拉升翻红但超 70% 个股下跌，市场宽度可避免“赚指数不赚钱”的错觉。",
  },
  alpha_spread: {
    title: "超额收益（Alpha 强弱差）",
    category: "market",
    plain: "当前标的在同一时间窗口内跑赢（或跑输）基准/对比标的的百分点。",
    formula: "Alpha = 主标的区间收益率 − 对比标的区间收益率",
    reference: "正值表示相对基准走强；对比宽基或所属行业板块可剥离大盘贝塔，识别个股自身强弱。",
  },
  pearson_corr: {
    title: "皮尔逊相关系数（r）",
    category: "market",
    plain: "衡量两只标的收益变动步调有多一致，取值范围 -1 到 +1。",
    formula: "Cov(R_A, R_B) ÷（σ_A × σ_B）",
    reference:
      "r ≥ 0.6 表示高度同涨同跌（共振）；r ≤ -0.35 表示具备负相关对冲属性，组合配置中低相关资产更能分散风险。",
  },
} satisfies Record<string, GlossaryEntry>;
