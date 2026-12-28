import type { GlossaryEntry } from "./types";

export const TECHNICAL_GLOSSARY = {
  ma_lines: {
    title: "移动平均线（MA）",
    category: "technical",
    plain: "过去 N 个交易日收盘价的算术平均值连成的曲线，用于平滑噪音观察趋势。",
    formula: "MA(N) = 过去 N 日收盘价之和 ÷ N",
    reference:
      "MA5/10/20 偏短期趋势，MA60 称生命线，MA250 约等于年线；震荡市中均线交叉容易频繁发出假信号。",
  },
  boll: {
    title: "布林带（BOLL 20）",
    category: "technical",
    plain: "以 20 日均线为中轨、上下各加减 2 倍标准差构成的动态价格通道。",
    formula: "中轨 = MA20；上/下轨 = MA20 ± 2 × σ(20)",
    reference:
      "通道收口常预示变盘临界点；在强趋势行情中股价可能持续沿上轨或下轨运行，切忌盲目逆势抄底。",
  },
  macd: {
    title: "指数平滑异同移动平均线（MACD）",
    category: "technical",
    plain: "通过快慢指数均线差值刻画趋势动能与加速/减速状态。",
    formula: "DIF = EMA12 − EMA26；DEA = EMA(DIF, 9)；柱 = 2 × (DIF − DEA)",
    reference: "属于典型的趋势跟踪滞后指标，在趋势行情有效、横向箱体震荡中易反复金叉死叉磨损。",
  },
  rsi: {
    title: "相对强弱指标（RSI）",
    category: "technical",
    plain: "衡量最近一段时间上涨动能占总波动的比例，取值 0~100。",
    formula: "RSI = 100 − 100 ÷（1 + 平均涨幅 ÷ 平均跌幅）",
    reference: "常规以 >70 偏超买、<30 偏超卖作为参考；强单边行情中 RSI 可长期钝化在高位或低位。",
  },
  kdj: {
    title: "随机指标（KDJ）",
    category: "technical",
    plain: "刻画收盘价在近期高低区间中的相对位置，对短期拐点反应灵敏。",
    formula: "RSV = (C − L_9) ÷ (H_9 − L_9) × 100；K/D 为平滑值，J = 3K − 2D",
    reference: "灵敏度高但噪声大，J 值可超出 0~100 范围；单独使用胜率偏低，常配合大周期趋势过滤。",
  },
  cyq: {
    title: "估算筹码分布（CYQ）",
    category: "technical",
    plain: "模拟展示当前流通股分别沉淀在哪些历史买入成本价位上，识别套牢盘与支撑峰。",
    formula: "按日 K 价格区间三角分布 + 每日换手率衰减递推近 300 交易日成本分布",
    reference: "属于基于日线换手率的数学估算模型（非交易所实盘账户数据），仅供结构辅助参考。",
  },
  cyq_profit_ratio: {
    title: "获利比例",
    category: "technical",
    plain: "在当前收盘价下方（处于账面盈利状态）的估算筹码占总筹码的比例。",
    formula: "成本价 ≤ 当前收盘价的筹码占比 × 100%",
    reference: "极低获利比例（<10%）提示多数筹码深套、抛压可能枯竭；接近 100% 代表几乎全员浮盈。",
  },
  cyq_avg_cost: {
    title: "市场平均成本与主筹码峰",
    category: "technical",
    plain: "平均成本是全市场估算持仓的加权均价，主筹码峰是筹码最密集的价位。",
    formula: "平均成本 = ∑（价位 × 该价位筹码占比）",
    reference: "主筹码峰在股价下方常形成心理支撑，在股价上方密集堆积时反弹易遭遇解套抛压。",
  },
  cyq_concentration: {
    title: "70% / 90% 筹码集中度",
    category: "technical",
    plain: "衡量绝大多数市场筹码价格分布得有多紧凑，数值越小说明成本越集中。",
    formula: "（区间上沿价 − 区间下沿价）÷（区间上沿价 + 区间下沿价）× 100%",
    reference: "集中度 <10% 通常说明经过充分换手成本高度收敛，往往对应方向选择窗口。",
  },
} satisfies Record<string, GlossaryEntry>;
