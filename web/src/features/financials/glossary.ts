export interface MetricGlossaryEntry {
  title: string;
  formula: string;
  benchmark: string;
  meaning: string;
}

export const METRIC_GLOSSARY: Record<string, MetricGlossaryEntry> = {
  roe: {
    title: "归母净资产收益率（ROE）",
    formula: "归母净利润 ÷ 期初期末平均归母净资产",
    benchmark: ">= 15% 属优秀护城河水平",
    meaning: "衡量股东每一元本金一年赚回的净利润，长期回报的核心锚点。",
  },
  roic: {
    title: "投入资本回报率（ROIC）",
    formula: "税后净营业利润（NOPAT）÷ 平均投入资本",
    benchmark: ">= 10% 优于大多数社会融资成本",
    meaning: "剔除负债杠杆干扰，直接检验主业生意的真实造血效率。",
  },
  fcf: {
    title: "自由现金流（FCF）",
    formula: "经营活动现金流净额（OCF）- 资本开支（CapEx）",
    benchmark: "长期 > 0 说明企业无需靠借新还旧维持增长",
    meaning: "扣除维持与扩产必需投入后，真正能自由分红或回购的真金白银。",
  },
  ocf_ratio: {
    title: "盈利含金量（净现比）",
    formula: "经营活动现金流净额 ÷ 净利润",
    benchmark: ">= 0.80 合格；>= 1.00 为现金牛特征",
    meaning: "判断账面利润是变成真实回款，还是停留在应收账款或存货里。",
  },
  cash_to_short_debt: {
    title: "现金短债比",
    formula: "货币资金 ÷ 短期有息负债",
    benchmark: ">= 1.20x 安全；< 1.00x 存在短期兑付压力",
    meaning: "衡量在手活钱能否瞬间覆盖一年内到期的刚性有息债务。",
  },
  net_margin: {
    title: "销售净利率",
    formula: "净利润 ÷ 营业总收入",
    benchmark: "越高代表定价权或费用管控越强",
    meaning: "杜邦第一因子：每一百元营业收入最终能留下多少净利润。",
  },
  asset_turnover: {
    title: "总资产周转率",
    formula: "营业总收入 ÷ 期初期末平均总资产",
    benchmark: "同业对比越高说明资产运营效率越快",
    meaning: "杜邦第二因子：薄利多销或高周转商业模式的核心驱动力。",
  },
  equity_multiplier: {
    title: "权益乘数",
    formula: "平均总资产 ÷ 平均归母净资产",
    benchmark: "一般工商 <= 2.5x 稳健；银行通常在 10x 左右",
    meaning: "杜邦第三因子：反映财务杠杆放大倍数，过高需警惕偿债风险。",
  },
  loan_to_deposit: {
    title: "银行存贷比",
    formula: "发放贷款及垫款 ÷ 吸收存款",
    benchmark: "通常 <= 85% 流动性较充裕",
    meaning: "反映银行存款转化为生息贷款的资产配置与流动性平衡程度。",
  },
};
