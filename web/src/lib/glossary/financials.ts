import type { GlossaryEntry } from "./types";

export const FINANCIALS_GLOSSARY = {
  roe: {
    title: "归母净资产收益率（ROE）",
    category: "financials",
    plain: "衡量公司用股东每一块钱净资产赚回多少利润，是价值投资最核心的盈利指标。",
    formula: "归母净利润 ÷ 期初期末平均归母净资产",
    reference:
      "MeowFin 对任一端净资产 ≤ 0 置空防跨零失真；高 ROE 需用杜邦拆解辨别是高利润率还是高杠杆驱动。",
  },
  roa: {
    title: "总资产收益率（ROA）",
    category: "financials",
    plain: "不区分借来的钱还是股东的钱，衡量公司全部资产的综合赚钱效率。",
    formula: "净利润 ÷ 期初期末平均总资产",
    reference:
      "总资产恒正，跨周期与跨杠杆结构可比性高于 ROE；银行业因高杠杆 ROA 通常在 0.6%~1.2%。",
  },
  roic: {
    title: "投入资本回报率（ROIC）",
    category: "financials",
    plain: "剔除资本结构干扰，衡量全部有息债权与股权投入产生的税后真实经营回报。",
    formula: "NOPAT ÷ 平均投入资本（所有者权益 + 总有息负债）",
    reference:
      "MeowFin v2 有效税率夹紧 [0%, 40%]，净现金企业采用含现金稳健口径，避免分母过小失真。",
  },
  gross_margin: {
    title: "销售毛利率",
    category: "financials",
    plain: "卖出一百元产品扣除直接生产成本后还剩多少钱，直观体现产品定价权与护城河。",
    formula: "（营业收入 − 营业成本）÷ 营业收入 × 100%",
    reference:
      "金融股（银行/券商/保险）无传统营业成本科目，按规范置空；跨行业毛利率不可直接横向攀比。",
  },
  parent_net_margin: {
    title: "归母净利率",
    category: "financials",
    plain:
      "每一百元营业收入扣除全部成本、费用、税费和少数股东损益后，真正落入母公司股东口袋的比例。",
    formula: "归母净利润 ÷ 营业总收入 × 100%",
    reference: "MeowFin v2 杜邦严格闭合：归母净利率 × 总资产周转率 × 权益乘数 = ROE。",
  },
  net_margin: {
    title: "合并净利率",
    category: "financials",
    plain: "合并报表口径下每单位营业收入最终留存的整体净利润比例。",
    formula: "净利润 ÷ 营业总收入 × 100%",
    reference: "包含少数股东损益；若长期显著高于归母净利率，说明优质子公司里外部少数股东占股较高。",
  },
  period_expense_ratio: {
    title: "期间总费用率",
    category: "financials",
    plain: "销售、管理、研发和财务四项日常经营费用吃掉了多少比例的营业收入。",
    formula: "（销售 + 管理 + 研发 + 财务费用）÷ 营业总收入 × 100%",
    reference:
      "财务费用为负时表示账面现金利息收入大于借款利息，会拉低总费用率；宜拆分研发费用单独观察。",
  },
  cagr_3y: {
    title: "3 年复合年均增速（CAGR）",
    category: "financials",
    plain: "如果过去 3 年按固定速度匀速增长，每年相当于涨了多少，可平滑单年基数波动。",
    formula: "（本期数值 ÷ 3 年前同期数值）^(1/3) − 1",
    reference: "仅当本期与 3 年前基期均为正数时计算，避免亏损转盈利算出无意义复数或极端值。",
  },
  fcf: {
    title: "自由现金流（FCF）",
    category: "financials",
    plain: "企业经营真正赚进来的现金，扣掉维持或扩建厂房设备后还能自由支配的“真金白银”。",
    formula: "经营活动现金流净额（OCF） − 资本开支（CapEx）",
    reference:
      "是持续分红、回购与还债的根本底气；高速扩产期 CapEx 偏高会阶段性压低 FCF，需结合行业周期看。",
  },
  ocf_ratio: {
    title: "净现比（OCF / 净利润）",
    category: "financials",
    plain: "检验账面赚到的利润里，到底有多少比例真收成了现金而不是停留在纸面应收款。",
    formula: "经营活动现金流净额 ÷ 净利润",
    reference: "1.0x 为利润与经营回款等额线；连续多年远低于 0.8x 需警惕盈利质量偏弱或激进赊销。",
  },
  cash_to_revenue: {
    title: "收现比",
    category: "financials",
    plain: "卖出去的一百元商品里，当期实际收到现金回款的比例。",
    formula: "销售商品/提供劳务收到的现金 ÷ 营业总收入",
    reference:
      "因现金流入含增值税，一般工商企业常态略高于 1.0x；长期低于 1.0x 提示应收账款或票据占款上升。",
  },
  sloan_accrual: {
    title: "Sloan 应计比率",
    category: "financials",
    plain: "量化基本面经典排雷指标，衡量净利润里“没收到现金的账面应计部分”占总资产比重。",
    formula: "（净利润 − 经营现金流净额）÷ 期初期末平均总资产",
    reference:
      "接近或低于 0% 说明现金支撑充分；显著为正（如 >10%）提示应计利润占比过高，未来业绩回撤风险大。",
  },
  debt_to_asset: {
    title: "资产负债率",
    category: "financials",
    plain: "公司总资产中有多少比例是靠负债（含欠供应商的钱和银行借款）撑起来的。",
    formula: "负债合计 ÷ 资产总计 × 100%",
    reference:
      "切忌一刀切：预收账款/合同负债这类无息经营负债越多反而代表话语权强，应重点盯有息负债占比。",
  },
  current_ratio: {
    title: "流动比率",
    category: "financials",
    plain: "一年内可变现的流动资产，能够覆盖多少倍一年内要还的流动负债。",
    formula: "流动资产合计 ÷ 流动负债合计",
    reference:
      "一般制造/贸易企业通常以 1.5x~2.0x 为稳健参考，但高周转零售或强预收企业低于 1.0x 也可能很安全。",
  },
  quick_ratio: {
    title: "速动比率",
    category: "financials",
    plain: "把相对难立刻变现的存货扣除后，衡量短期资产对流动负债的即时偿付能力。",
    formula: "（流动资产 − 存货）÷ 流动负债",
    reference:
      "1.0x 为等额覆盖参考线；相比流动比率更严格，适合检验存货占比高的制造/消费企业短期流动性。",
  },
  net_cash: {
    title: "净现金 / 净有息负债",
    category: "financials",
    plain: "公司账上的现金把全部要付利息的借款还清后，还剩多少余钱（或还倒欠多少）。",
    formula: "货币资金 − 总有息负债",
    reference: "正值为净现金头寸，财务安全垫极厚；负值为净有息负债，需关注利息覆盖与再融资能力。",
  },
  cash_to_short_debt: {
    title: "现金短债比",
    category: "financials",
    plain: "手里现有的货币资金够不够一次性覆盖一年内到期的刚性有息短债。",
    formula: "货币资金 ÷ 短期有息负债",
    reference: "1.0x 为底线参考；若持续低于 1.0x 且经营现金流偏弱，需高度警惕短期流动性违约风险。",
  },
  goodwill_to_equity: {
    title: "商誉占净资产比例",
    category: "financials",
    plain: "并购溢价形成的无形“商誉”占到公司净资产的比重，越高则并购暴雷风险越大。",
    formula: "商誉 ÷ 归母股东权益合计 × 100%",
    reference:
      "被并购标的业绩不达预期时会触发商誉大额减值直接吞噬净利润；占比超 20%~30% 需重点核查并购史。",
  },
  asset_turnover: {
    title: "总资产周转率",
    category: "financials",
    plain: "一块钱资产一年能滚出几块钱营业收入，反映资产运营的“翻台率”。",
    formula: "营业总收入 ÷ 期初期末平均总资产",
    reference: "杜邦第二因子；商超零售周转极快，水电/重化工周转慢，宜与自身历史及同业横向对比。",
  },
  equity_multiplier: {
    title: "权益乘数",
    category: "financials",
    plain: "总资产是股东净资产的多少倍，直观反映企业的财务杠杆放大倍数。",
    formula: "期初期末平均总资产 ÷ 期初期末平均归母净资产",
    reference: "杜邦第三因子；一般工商多在 1.2x~3.0x，商业银行因吸收存款特性通常在 8x~15x。",
  },
  dio: {
    title: "存货周转天数（DIO）",
    category: "financials",
    plain: "一批商品从买进原材料到卖出去结转成本，平均要在仓库里躺多少天。",
    formula: "平均存货 × 周期天数 ÷ 营业成本",
    reference:
      "MeowFin v2 按实际流量窗口匹配天数（Q1=90/H1=180/Q3=270/FY&TTM=365）；异常拉长需警惕滞销减值。",
  },
  dso: {
    title: "应收账款周转天数（DSO）",
    category: "financials",
    plain: "货卖出去确认收入后，平均要等多少天才能把货款从客户手里收回来。",
    formula: "平均应收账款 × 周期天数 ÷ 营业总收入",
    reference: "天数越短说明下游回款越快、话语权越强；突然拉长可能意味着靠放松赊销条件冲业绩。",
  },
  dpo: {
    title: "应付账款周转天数（DPO）",
    category: "financials",
    plain: "采购进货后平均可以拖多少天再给上游供应商结账，体现对上游的占款能力。",
    formula: "平均应付账款及票据 × 周期天数 ÷ 营业成本",
    reference:
      "龙头企业往往拥有较长 DPO 实现“免费用供应商的钱做生意”，但资金链紧张企业被动拖欠除外。",
  },
  ccc: {
    title: "现金转换周期（CCC）",
    category: "financials",
    plain: "从掏现金采购到卖货收回现金，完整一轮生意净占用公司自有资金多少天。",
    formula: "DIO（存货天数）+ DSO（应收天数）− DPO（应付天数）",
    reference:
      "为负值代表“先收下游货款、后付上游货款”的负营运资金模式，常见于极具议价权的产业链龙头。",
  },
  contract_liab_to_revenue: {
    title: "合同负债 / 营收",
    category: "financials",
    plain: "客户提前打给公司的预收货款占营业收入的比例，相当于“锁定在手的未来业绩蓄水池”。",
    formula: "期末合同负债 ÷ 营业总收入 × 100%",
    reference:
      "在白酒、软件 SaaS、高端装备等行业中，合同负债同比增速是前瞻观察景气度的重要先行指标。",
  },
  loan_to_deposit: {
    title: "银行存贷比",
    category: "financials",
    plain: "商业银行把吸收来的存款放出去变成生息贷款的比例。",
    formula: "发放贷款及垫款 ÷ 吸收存款 × 100%",
    reference: "偏低说明资金闲置或偏向同业/债券配置；过高则可能面临存款吸收压力与流动性约束。",
  },
  ttm_dividend_yield: {
    title: "TTM 滚动股息率",
    category: "financials",
    plain: "按当前股价买入并持有，对照过去 365 天实际派现金额估算的年化现金分红回报率。",
    formula: "过去 365 天内已除权每股/份税前派现之和 ÷ 当日收盘价 × 100%",
    reference:
      "MeowFin 按 (T-365天, T] 双指针滑窗回填每日历史股息率；特别一次性大额分红可能阶段性推高 TTM 股息率。",
  },
} satisfies Record<string, GlossaryEntry>;
