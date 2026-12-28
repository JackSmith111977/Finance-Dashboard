import type { GlossaryEntry } from "./types";

export const ETF_GLOSSARY = {
  iopv: {
    title: "IOPV 实时参考净值",
    category: "etf",
    plain: "盘中每 15 秒按一篮子成分股实时股价算出来的 ETF“真实理论价值”。",
    formula: "（篮子内成分股实时市值之和 + 预估现金差额）÷ 最小申赎单位份数",
    reference: "二级市场场内交易价围绕 IOPV 波动；买卖 ETF 时应先看 IOPV，避免高价接盘。",
  },
  premium_rate: {
    title: "ETF 折溢价率",
    category: "etf",
    plain: "场内买价相比实时参考净值（IOPV）贵了还是便宜了多少。",
    formula: "（场内现价 − IOPV）÷ IOPV × 100%",
    reference:
      "正值为溢价（买贵了），负值为折价（买便宜了）；热门跨境 ETF 溢价过高时存在剧烈回落风险。",
  },
  unit_nav: {
    title: "官方单位净值（NAV）",
    category: "etf",
    plain: "基金公司每个交易日收盘后精准核算并公布的每份基金净资产。",
    formula: "（基金总资产 − 基金总负债）÷ 基金总份额",
    reference: "盘中看 IOPV，盘后看官方 NAV；日间波动以场内价格为准，长期真实回报看累计净值。",
  },
  fund_scale_shares: {
    title: "基金规模与总份额",
    category: "etf",
    plain: "总份额是基金发行的份数，乘以净值即为基金规模；份额变化反映大资金净申赎。",
    formula: "基金规模 ≈ 基金总份额 × 实时净值 / IOPV",
    reference:
      "规模过小（如 < 2 亿元）的 ETF 流动性较差且有清盘风险；大资金越跌越买常体现为份额逆势放大。",
  },
  etf_pcf: {
    title: "PCF 每日申赎清单",
    category: "etf",
    plain: "交易所每日开盘前公布的 ETF 精确一篮子股票构成清单，比季报更实时。",
    formula: "单只成分股权重 = 篮子股数 × 现价 ÷ 最小申赎单位净值",
    reference: "MeowFin 优先使用每日 PCF 穿透 ETF 持仓，无法获取时自动降级为基金季报前十大重仓。",
  },
  cr10: {
    title: "前十大集中度（CR10）",
    category: "etf",
    plain: "前 10 大重仓股合计占整只 ETF 或指数的权重比例。",
    formula: "∑（权重排名前 10 成分股的权重占比）",
    reference:
      "CR10 越高说明走势越受少数龙头绑架（如某些行业 ETF 超 60%），宽基指数通常在 20%~35% 更分散。",
  },
  constituent_contribution: {
    title: "当日拉动贡献",
    category: "etf",
    plain: "单只成分股当天的涨跌，对整只 ETF 或指数涨跌幅贡献了多少个百分点。",
    formula: "成分股权重 × 成分股当日涨跌幅",
    reference: "按贡献排序可 1 秒看清今天到底是哪几只权重股把整只 ETF 拉起或砸盘。",
  },
  etf_dividend_rollover: {
    title: "ETF 现金分红与净值滚存",
    category: "etf",
    plain: "ETF 收到的成分股分红，既可现金派发给持有人，也可直接留存计入净值复利。",
    formula: "单次每份派现 = 当日累计分红 − 前一次累计分红",
    reference:
      "很多行业/成长 ETF 成立以来从未现金分红，并非没有股息，而是默认滚入单位净值自动再投资。",
  },
} satisfies Record<string, GlossaryEntry>;
