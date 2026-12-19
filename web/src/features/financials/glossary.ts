export interface MetricGlossaryEntry {
  title: string;
  formula: string;
  reference: string;
  meaning: string;
}

export const METRIC_GLOSSARY: Record<string, MetricGlossaryEntry> = {
  roe: {
    title: "归母净资产收益率（ROE）",
    formula: "归母净利润 ÷ 期初期末平均归母净资产",
    reference: "任一端净资产 <= 0 时置空防跨零失真",
    meaning: "衡量归属于母公司股东每一元净资产产生的当期净利润。",
  },
  roa: {
    title: "总资产收益率（ROA）",
    formula: "净利润 ÷ 期初期末平均总资产",
    reference: "总资产恒正，跨周期可比性高于 ROE",
    meaning: "剔除资本结构杠杆差异，衡量全部资产的盈利效率。",
  },
  roic: {
    title: "投入资本回报率（ROIC）",
    formula: "NOPAT ÷ 平均投入资本（所有者权益 + 总有息负债）",
    reference: "有效税率夹紧 [0%, 40%]；净现金企业不扣全额现金",
    meaning: "衡量全部投入资本（债权 + 股权）产生的税后经营回报率。",
  },
  parent_net_margin: {
    title: "归母净利率",
    formula: "归母净利润 ÷ 营业总收入",
    reference: "杜邦严格闭合：归母净利率 × 总资产周转率 × 权益乘数 = ROE",
    meaning: "每单位营业收入最终归属于母公司股东的净利润比例。",
  },
  net_margin: {
    title: "合并净利率",
    formula: "净利润 ÷ 营业总收入",
    reference: "含少数股东损益，高于归母净利率时说明少数股东利润占比高",
    meaning: "衡量整体合并报表层面的营收留存比例。",
  },
  period_expense_ratio: {
    title: "期间总费用率",
    formula: "（销售 + 管理 + 研发 + 财务费用）÷ 营业总收入",
    reference: "财务费用为负时代表净利息收入抵减费用",
    meaning: "反映除营业成本外，日常运营、研发与融资消耗占收入的比例。",
  },
  cagr_3y: {
    title: "3 年复合年均增速（CAGR）",
    formula: "（本期数值 ÷ 3 年前同期数值）^(1/3) − 1",
    reference: "仅当本期与 3 年前基期均为正数时计算",
    meaning: "平滑单年基数波动，刻画中期规模或利润增长斜率。",
  },
  fcf: {
    title: "自由现金流（FCF）",
    formula: "经营活动现金流净额（OCF） − 资本开支（CapEx）",
    reference: "需结合企业所处扩产周期或收割周期观察",
    meaning: "扣除购建长期资产现金支出后，企业可自主支配的现金余额。",
  },
  ocf_ratio: {
    title: "净现比（OCF / 净利润）",
    formula: "经营活动现金流净额 ÷ 净利润",
    reference: "1.0x 为账面利润与经营回款等额线",
    meaning: "衡量账面净利润中有多少比例转化为经营活动现金流入。",
  },
  cash_to_revenue: {
    title: "收现比",
    formula: "销售商品/提供劳务收到的现金 ÷ 营业总收入",
    reference: "含增值税影响；长期低于 1.0x 提示赊销或票据占款上升",
    meaning: "衡量营业收入当期收到现金的实际回款比例。",
  },
  sloan_accrual: {
    title: "Sloan 应计比率",
    formula: "（净利润 − 经营现金流净额）÷ 期初期末平均总资产",
    reference: "接近或低于 0% 表示现金支撑充分；显著为正提示应计项目占比高",
    meaning: "量化基本面研究中衡量非现金应计利润占比的经典检验指标。",
  },
  quick_ratio: {
    title: "速动比率",
    formula: "（流动资产 − 存货）÷ 流动负债",
    reference: "1.0x 为流动变现资产等额覆盖流动负债参考线",
    meaning: "剔除变现较慢的存货后，衡量短期资产对流动负债的即时覆盖度。",
  },
  net_cash: {
    title: "净现金 / 净有息负债",
    formula: "货币资金 − 总有息负债",
    reference: "正值为净现金头寸，负值为净有息负债头寸",
    meaning: "直接揭示企业账面资金扣除全部刚性有息债务后的净头寸。",
  },
  cash_to_short_debt: {
    title: "现金短债比",
    formula: "货币资金 ÷ 短期有息负债",
    reference: "1.0x 为货币资金等额覆盖一年内到期刚性短债",
    meaning: "衡量在手货币资金对短期刚性有息债务的覆盖倍数。",
  },
  asset_turnover: {
    title: "总资产周转率",
    formula: "营业总收入 ÷ 期初期末平均总资产",
    reference: "随商业模式（重资产/轻资产）差异显著，宜纵向及同业对比",
    meaning: "杜邦第二因子，衡量每单位总资产带动的营业收入倍数。",
  },
  equity_multiplier: {
    title: "权益乘数",
    formula: "期初期末平均总资产 ÷ 期初期末平均归母净资产",
    reference: "一般工商多在 1.2x~3.0x；银行业通常在 8x~15x",
    meaning: "杜邦第三因子，反映总资产相对于归母净资产的杠杆放大倍数。",
  },
  dio: {
    title: "存货周转天数（DIO）",
    formula: "平均存货 × 周期天数 ÷ 营业成本",
    reference: "按实际流量窗口匹配天数（Q1=90 / H1=180 / Q3=270 / FY&TTM=365）",
    meaning: "衡量存货从购入到销售结转的平均停留天数。",
  },
  dso: {
    title: "应收账款周转天数（DSO）",
    formula: "平均应收账款 × 周期天数 ÷ 营业总收入",
    reference: "上升表示客户结算周期拉长或赊销占比增加",
    meaning: "衡量从确认收入到收回现金的平均等待天数。",
  },
  dpo: {
    title: "应付账款周转天数（DPO）",
    formula: "平均应付账款及票据 × 周期天数 ÷ 营业成本",
    reference: "较高通常说明对上游供应商拥有更长账期",
    meaning: "衡量企业占用上游供应商货款的平均天数。",
  },
  ccc: {
    title: "现金转换周期（CCC）",
    formula: "DIO + DSO − DPO",
    reference: "为负值代表企业先收下游款后付上游款（负营运资金占用）",
    meaning: "刻画从现金流出采购到销售回款的完整资金占用天数。",
  },
  loan_to_deposit: {
    title: "银行存贷比",
    formula: "发放贷款及垫款 ÷ 吸收存款",
    reference: "观察存款资金配置为生息贷款的比例",
    meaning: "衡量商业银行资产负债表的核心流动性与存贷匹配度。",
  },
};
