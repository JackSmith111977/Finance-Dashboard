"""财报 Canonical 标准科目字典、三通道字段映射与数值归一化。"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Literal

StatementType = Literal["BALANCE_SHEET", "INCOME_STATEMENT", "CASH_FLOW"]
ReportTemplateType = Literal["GENERAL", "BANK", "SECURITIES", "INSURANCE"]

CANONICAL_SCHEMA_VERSION = 1
FOUR_DP = Decimal("0.0001")
ZERO = Decimal("0")


@dataclass(frozen=True, slots=True)
class StatementLineMeta:
    """原始三表展示元数据（用于标准化有序输出）。"""

    key: str
    label: str
    group: str
    is_highlight: bool = False
    depth: int = 0
    templates: tuple[str, ...] = ("GENERAL", "BANK", "SECURITIES", "INSURANCE")


BALANCE_SHEET_LINES: tuple[StatementLineMeta, ...] = (
    StatementLineMeta("total_assets", "资产总计", "资产合计", True, 0),
    StatementLineMeta("current_assets", "流动资产合计", "流动资产", True, 0, ("GENERAL",)),
    StatementLineMeta("cash_and_equivalents", "货币资金", "流动资产", True, 1),
    StatementLineMeta(
        "cash_and_pbc_deposits",
        "现金及存放中央银行款项",
        "银行核心资产",
        True,
        1,
        ("BANK",),
    ),
    StatementLineMeta("interbank_deposits", "存放同业款项", "银行核心资产", False, 1, ("BANK",)),
    StatementLineMeta("loans_and_advances", "发放贷款及垫款", "银行核心资产", True, 1, ("BANK",)),
    StatementLineMeta("financial_investments", "金融资产投资", "金融资产", False, 1),
    StatementLineMeta("accounts_receivable", "应收账款", "流动资产", True, 1),
    StatementLineMeta("notes_receivable", "应收票据及融资", "流动资产", False, 1),
    StatementLineMeta("prepayments", "预付款项", "流动资产", False, 1),
    StatementLineMeta("inventory", "存货", "流动资产", True, 1),
    StatementLineMeta("fixed_assets", "固定资产", "非流动资产", True, 1),
    StatementLineMeta("cip", "在建工程", "非流动资产", False, 1),
    StatementLineMeta("intangible_assets", "无形资产", "非流动资产", False, 1),
    StatementLineMeta("goodwill", "商誉", "非流动资产", True, 1),
    StatementLineMeta("long_term_equity_investment", "长期股权投资", "非流动资产", False, 1),
    StatementLineMeta("total_liabilities", "负债合计", "负债合计", True, 0),
    StatementLineMeta("current_liabilities", "流动负债合计", "流动负债", True, 0, ("GENERAL",)),
    StatementLineMeta("short_term_loans", "短期借款", "有息负债", True, 1),
    StatementLineMeta("non_current_liab_due_1y", "一年内到期的非流动负债", "有息负债", False, 1),
    StatementLineMeta("accounts_payable", "应付账款及票据", "无息经营负债", False, 1),
    StatementLineMeta("contract_liabilities", "合同负债（预收款项）", "无息经营负债", True, 1),
    StatementLineMeta("customer_deposits", "吸收存款", "银行核心负债", True, 1, ("BANK",)),
    StatementLineMeta(
        "interbank_liabilities",
        "同业存放与拆入",
        "银行核心负债",
        False,
        1,
        ("BANK",),
    ),
    StatementLineMeta("long_term_loans", "长期借款", "有息负债", False, 1),
    StatementLineMeta("bonds_payable", "应付债券", "有息负债", False, 1),
    StatementLineMeta("lease_liabilities", "租赁负债", "有息负债", False, 1),
    StatementLineMeta("short_term_debt", "短期有息负债（派生）", "有息负债", True, 1),
    StatementLineMeta(
        "long_term_debt",
        "长期有息负债（派生）",
        "有息负债",
        False,
        1,
        ("GENERAL", "SECURITIES", "INSURANCE"),
    ),
    StatementLineMeta("interest_bearing_debt", "总有息负债（派生）", "有息负债", True, 1),
    StatementLineMeta(
        "non_interest_liabilities",
        "经营性无息负债（派生）",
        "无息经营负债",
        False,
        1,
        ("GENERAL", "SECURITIES", "INSURANCE"),
    ),
    StatementLineMeta("total_equity", "所有者权益合计", "股东权益", True, 0),
    StatementLineMeta("parent_equity", "归属于母公司股东权益", "股东权益", True, 1),
    StatementLineMeta("minority_equity", "少数股东权益", "股东权益", False, 1),
    StatementLineMeta("share_capital", "实收资本（或股本）", "股东权益", False, 1),
    StatementLineMeta("undistributed_profit", "未分配利润", "股东权益", False, 1),
)

INCOME_STATEMENT_LINES: tuple[StatementLineMeta, ...] = (
    StatementLineMeta("total_operating_revenue", "营业总收入", "营业收入", True, 0),
    StatementLineMeta("operating_revenue", "营业收入", "营业收入", True, 1),
    StatementLineMeta(
        "net_interest_income",
        "利息净收入",
        "银行业务收入",
        True,
        1,
        ("BANK",),
    ),
    StatementLineMeta(
        "net_fee_income",
        "手续费及佣金净收入",
        "金融手续费",
        True,
        1,
        ("BANK", "SECURITIES"),
    ),
    StatementLineMeta("earned_premiums", "已赚保费", "保险业务收入", True, 1, ("INSURANCE",)),
    StatementLineMeta("total_operating_cost", "营业总成本", "营业成本与费用", False, 0),
    StatementLineMeta("operating_cost", "营业成本", "营业成本与费用", True, 1, ("GENERAL",)),
    StatementLineMeta("operating_tax", "税金及附加", "营业成本与费用", False, 1),
    StatementLineMeta("selling_expense", "销售费用", "期间费用", False, 1, ("GENERAL",)),
    StatementLineMeta("admin_expense", "管理费用", "期间费用", False, 1, ("GENERAL",)),
    StatementLineMeta("rd_expense", "研发费用", "期间费用", True, 1, ("GENERAL",)),
    StatementLineMeta("finance_expense", "财务费用", "期间费用", False, 1, ("GENERAL",)),
    StatementLineMeta(
        "business_and_manage_expense",
        "业务及管理费",
        "金融营业支出",
        True,
        1,
        ("BANK", "SECURITIES", "INSURANCE"),
    ),
    StatementLineMeta("credit_impairment_loss", "信用减值损失", "减值与损益", False, 1),
    StatementLineMeta("asset_impairment_loss", "资产减值损失", "减值与损益", False, 1),
    StatementLineMeta("investment_income", "投资净收益", "其他经营损益", False, 1),
    StatementLineMeta("fair_value_change_income", "公允价值变动收益", "其他经营损益", False, 1),
    StatementLineMeta("other_income", "其他收益", "其他经营损益", False, 1),
    StatementLineMeta("operating_profit", "营业利润", "利润汇总", True, 0),
    StatementLineMeta("non_operating_income", "营业外收入", "营业外收支", False, 1),
    StatementLineMeta("non_operating_expense", "营业外支出", "营业外收支", False, 1),
    StatementLineMeta("total_profit", "利润总额", "利润汇总", True, 0),
    StatementLineMeta("income_tax", "所得税费用", "税负", False, 1),
    StatementLineMeta("net_profit", "净利润", "净利润", True, 0),
    StatementLineMeta("parent_net_profit", "归属于母公司股东的净利润", "净利润", True, 1),
    StatementLineMeta("minority_interest_profit", "少数股东损益", "净利润", False, 1),
    StatementLineMeta("deducted_net_profit", "扣除非经常性损益后的净利润", "净利润", True, 1),
    StatementLineMeta("basic_eps", "基本每股收益（元）", "每股指标", True, 0),
    StatementLineMeta("diluted_eps", "稀释每股收益（元）", "每股指标", False, 0),
)

CASH_FLOW_LINES: tuple[StatementLineMeta, ...] = (
    StatementLineMeta("sales_cash_received", "销售商品、提供劳务收到的现金", "经营现金流", True, 1),
    StatementLineMeta("operating_cash_inflow", "经营活动现金流入小计", "经营现金流", False, 1),
    StatementLineMeta("operating_cash_outflow", "经营活动现金流出小计", "经营现金流", False, 1),
    StatementLineMeta("operating_cash_flow", "经营活动产生的现金流量净额", "经营现金流", True, 0),
    StatementLineMeta("investing_cash_inflow", "投资活动现金流入小计", "投资现金流", False, 1),
    StatementLineMeta("capex", "购建固定/无形/长期资产支付的现金", "投资现金流", True, 1),
    StatementLineMeta("investing_cash_outflow", "投资活动现金流出小计", "投资现金流", False, 1),
    StatementLineMeta("investing_cash_flow", "投资活动产生的现金流量净额", "投资现金流", True, 0),
    StatementLineMeta("financing_cash_inflow", "筹资活动现金流入小计", "筹资现金流", False, 1),
    StatementLineMeta(
        "dividends_paid_cash", "分配股利、利润或偿付利息支付的现金", "筹资现金流", True, 1
    ),
    StatementLineMeta("financing_cash_outflow", "筹资活动现金流出小计", "筹资现金流", False, 1),
    StatementLineMeta("financing_cash_flow", "筹资活动产生的现金流量净额", "筹资现金流", True, 0),
    StatementLineMeta("net_cash_increase", "现金及现金等价物净增加额", "现金净变动", True, 0),
    StatementLineMeta("ending_cash_equivalents", "期末现金及现金等价物余额", "现金余额", True, 0),
)

STATEMENT_LINES_BY_TYPE: dict[StatementType, tuple[StatementLineMeta, ...]] = {
    "BALANCE_SHEET": BALANCE_SHEET_LINES,
    "INCOME_STATEMENT": INCOME_STATEMENT_LINES,
    "CASH_FLOW": CASH_FLOW_LINES,
}

# Canonical Key -> 各通道源字段同义元组（按优先级排序）
EM_BS_MAP: dict[str, tuple[str, ...]] = {
    "total_assets": ("TOTAL_ASSETS",),
    "current_assets": ("TOTAL_CURRENT_ASSETS",),
    "cash_and_equivalents": ("MONETARYFUNDS",),
    "cash_and_pbc_deposits": ("CASH_DEPOSIT_PBC",),
    "interbank_deposits": ("DEPOSIT_INTERBANK",),
    "loans_and_advances": ("LOAN_ADVANCE",),
    "financial_investments": (
        "FVTPL_FINASSET",
        "AMORTIZE_COST_FINASSET",
        "FVTOCI_FINASSET",
        "OTHER_EQUITY_INVEST",
    ),
    "accounts_receivable": ("ACCOUNTS_RECE", "NOTE_ACCOUNTS_RECE"),
    "notes_receivable": ("FINANCE_RECE",),
    "prepayments": ("PREPAYMENT",),
    "inventory": ("INVENTORY",),
    "fixed_assets": ("FIXED_ASSET",),
    "cip": ("CIP",),
    "intangible_assets": ("INTANGIBLE_ASSET",),
    "goodwill": ("GOODWILL",),
    "long_term_equity_investment": ("LONG_EQUITY_INVEST",),
    "total_liabilities": ("TOTAL_LIABILITIES",),
    "current_liabilities": ("TOTAL_CURRENT_LIAB",),
    "short_term_loans": ("SHORT_LOAN",),
    "non_current_liab_due_1y": ("NONCURRENT_LIAB_1YEAR",),
    "accounts_payable": ("ACCOUNTS_PAYABLE", "NOTE_ACCOUNTS_PAYABLE"),
    "contract_liabilities": ("CONTRACT_LIAB", "ADVANCE_RECEIVABLES"),
    "customer_deposits": ("ACCEPT_DEPOSIT",),
    "interbank_liabilities": ("IOFI_DEPOSIT", "ACCEPT_DEPOSIT_INTERBANK"),
    "long_term_loans": ("LONG_LOAN",),
    "bonds_payable": ("BOND_PAYABLE",),
    "lease_liabilities": ("LEASE_LIAB",),
    "total_equity": ("TOTAL_EQUITY",),
    "parent_equity": ("TOTAL_PARENT_EQUITY", "PARENT_EQUITY", "TOTAL_PARENT_EQUITY_BALANCE"),
    "minority_equity": ("MINORITY_EQUITY",),
    "share_capital": ("SHARE_CAPITAL",),
    "undistributed_profit": ("UNASSIGN_RPOFIT",),
}

EM_IS_MAP: dict[str, tuple[str, ...]] = {
    "total_operating_revenue": ("TOTAL_OPERATE_INCOME", "OPERATE_INCOME"),
    "operating_revenue": ("OPERATE_INCOME", "TOTAL_OPERATE_INCOME"),
    "net_interest_income": ("INTEREST_NI",),
    "interest_income": ("INTEREST_INCOME",),
    "interest_expense": ("INTEREST_EXPENSE",),
    "net_fee_income": ("FEE_COMMISSION_NI",),
    "earned_premiums": ("EARNED_PREMIUM",),
    "total_operating_cost": ("TOTAL_OPERATE_COST", "OPERATE_EXPENSE"),
    "operating_cost": ("OPERATE_COST",),
    "operating_tax": ("OPERATE_TAX_ADD",),
    "selling_expense": ("SALE_EXPENSE",),
    "admin_expense": ("MANAGE_EXPENSE",),
    "rd_expense": ("RESEARCH_EXPENSE",),
    "finance_expense": ("FINANCE_EXPENSE",),
    "business_and_manage_expense": ("BUSINESS_MANAGE_EXPENSE",),
    "credit_impairment_loss": ("CREDIT_IMPAIRMENT_INCOME", "CREDIT_IMPAIRMENT_LOSS"),
    "asset_impairment_loss": ("ASSET_IMPAIRMENT_INCOME", "ASSET_IMPAIRMENT_LOSS"),
    "investment_income": ("INVEST_INCOME",),
    "fair_value_change_income": ("FAIRVALUE_CHANGE_INCOME",),
    "other_income": ("OTHER_INCOME",),
    "asset_disposal_income": ("ASSET_DISPOSAL_INCOME",),
    "operating_profit": ("OPERATE_PROFIT",),
    "non_operating_income": ("NONBUSINESS_INCOME",),
    "non_operating_expense": ("NONBUSINESS_EXPENSE",),
    "total_profit": ("TOTAL_PROFIT",),
    "income_tax": ("INCOME_TAX",),
    "net_profit": ("NETPROFIT",),
    "parent_net_profit": ("PARENT_NETPROFIT",),
    "minority_interest_profit": ("MINORITY_INTEREST",),
    "deducted_net_profit": ("DEDUCT_PARENT_NETPROFIT",),
    "basic_eps": ("BASIC_EPS",),
    "diluted_eps": ("DILUTED_EPS",),
}

EM_CF_MAP: dict[str, tuple[str, ...]] = {
    "sales_cash_received": ("SALES_SERVICES",),
    "operating_cash_inflow": ("TOTAL_OPERATE_INFLOW",),
    "operating_cash_outflow": ("TOTAL_OPERATE_OUTFLOW",),
    "operating_cash_flow": ("NETCASH_OPERATE",),
    "investing_cash_inflow": ("TOTAL_INVEST_INFLOW",),
    "capex": ("CONSTRUCT_LONG_ASSET",),
    "investing_cash_outflow": ("TOTAL_INVEST_OUTFLOW",),
    "investing_cash_flow": ("NETCASH_INVEST",),
    "financing_cash_inflow": ("TOTAL_FINANCE_INFLOW",),
    "dividends_paid_cash": ("ASSIGN_DIVIDEND_PORFIT",),
    "financing_cash_outflow": ("TOTAL_FINANCE_OUTFLOW",),
    "financing_cash_flow": ("NETCASH_FINANCE",),
    "net_cash_increase": ("CCE_ADD",),
    "ending_cash_equivalents": ("END_CCE",),
}

SINA_BS_MAP: dict[str, tuple[str, ...]] = {
    "total_assets": ("资产总计",),
    "current_assets": ("流动资产合计",),
    "cash_and_equivalents": ("货币资金",),
    "cash_and_pbc_deposits": ("现金及存放中央银行款项", "存放中央银行款"),
    "interbank_deposits": ("存放同业款项",),
    "loans_and_advances": ("发放贷款及垫款净额", "发放贷款及垫款"),
    "financial_investments": (
        "交易性金融资产",
        "可供出售金融资产",
        "以摊余成本计量的金融资产",
        "其他债权投资",
        "其他权益工具投资",
    ),
    "accounts_receivable": ("应收账款",),
    "notes_receivable": ("应收款项融资", "应收票据"),
    "prepayments": ("预付款项", "预付账款"),
    "inventory": ("存货",),
    "fixed_assets": ("固定资产净额", "固定资产合计", "固定资产"),
    "cip": ("在建工程",),
    "intangible_assets": ("无形资产",),
    "goodwill": ("商誉",),
    "long_term_equity_investment": ("长期股权投资",),
    "total_liabilities": ("负债合计",),
    "current_liabilities": ("流动负债合计",),
    "short_term_loans": ("短期借款",),
    "non_current_liab_due_1y": ("一年内到期的非流动负债",),
    "accounts_payable": ("应付账款", "应付票据及应付账款"),
    "contract_liabilities": ("合同负债", "预收款项"),
    "customer_deposits": ("客户存款(吸收存款)", "吸收存款"),
    "interbank_liabilities": ("其中:同业存放款项", "同业及其他金融机构存放款项"),
    "long_term_loans": ("长期借款",),
    "bonds_payable": ("应付债券",),
    "lease_liabilities": ("租赁负债",),
    "total_equity": ("所有者权益(或股东权益)合计", "股东权益", "所有者权益合计"),
    "parent_equity": ("归属于母公司股东权益合计", "归属于母公司股东的权益"),
    "minority_equity": ("少数股东权益",),
    "share_capital": ("实收资本(或股本)", "股本"),
    "undistributed_profit": ("未分配利润",),
}

SINA_IS_MAP: dict[str, tuple[str, ...]] = {
    "total_operating_revenue": ("营业总收入", "营业收入"),
    "operating_revenue": ("营业收入", "营业总收入"),
    "net_interest_income": ("净利息收入", "利息净收入"),
    "interest_income": ("利息收入",),
    "interest_expense": ("利息支出",),
    "net_fee_income": ("手续费及佣金净收入",),
    "earned_premiums": ("已赚保费",),
    "total_operating_cost": ("营业总成本", "营业支出"),
    "operating_cost": ("营业成本",),
    "operating_tax": ("营业税金及附加", "税金及附加"),
    "selling_expense": ("销售费用",),
    "admin_expense": ("管理费用",),
    "rd_expense": ("研发费用",),
    "finance_expense": ("财务费用",),
    "business_and_manage_expense": ("业务及管理费用", "业务及管理费"),
    "credit_impairment_loss": ("信用减值损失",),
    "asset_impairment_loss": ("资产减值损失",),
    "investment_income": ("投资收益",),
    "fair_value_change_income": ("公允价值变动收益/(损失)", "公允价值变动收益"),
    "other_income": ("其他收益",),
    "asset_disposal_income": ("资产处置收益",),
    "operating_profit": ("营业利润",),
    "non_operating_income": ("加:营业外收入", "营业外收入"),
    "non_operating_expense": ("减:营业外支出", "营业外支出"),
    "total_profit": ("利润总额",),
    "income_tax": ("减:所得税", "所得税费用"),
    "net_profit": ("净利润",),
    "parent_net_profit": ("归属于母公司所有者的净利润", "归属于母公司的净利润"),
    "minority_interest_profit": ("少数股东损益",),
    "deducted_net_profit": ("扣除非经常性损益后的净利润",),
    "basic_eps": ("基本每股收益",),
    "diluted_eps": ("稀释每股收益",),
}

SINA_CF_MAP: dict[str, tuple[str, ...]] = {
    "sales_cash_received": ("销售商品、提供劳务收到的现金",),
    "operating_cash_inflow": ("经营活动现金流入小计",),
    "operating_cash_outflow": ("经营活动现金流出小计",),
    "operating_cash_flow": ("经营活动产生的现金流量净额",),
    "investing_cash_inflow": ("投资活动现金流入小计",),
    "capex": ("购建固定资产、无形资产和其他长期资产支付的现金",),
    "investing_cash_outflow": ("投资活动现金流出小计",),
    "investing_cash_flow": ("投资活动产生的现金流量净额",),
    "financing_cash_inflow": ("筹资活动现金流入小计",),
    "dividends_paid_cash": ("分配股利、利润或偿付利息支付的现金",),
    "financing_cash_outflow": ("筹资活动现金流出小计",),
    "financing_cash_flow": ("筹资活动产生的现金流量净额",),
    "net_cash_increase": ("现金及现金等价物净增加额",),
    "ending_cash_equivalents": ("期末现金及现金等价物余额",),
}

THS_BS_MAP: dict[str, tuple[str, ...]] = {
    "total_assets": ("assets_total",),
    "current_assets": ("total_current_assets",),
    "cash_and_equivalents": ("total_cash", "cash"),
    "accounts_receivable": ("accounts_receivable", "receivable_notes_and_accounts"),
    "notes_receivable": ("receivable_financing", "notes_receivable"),
    "inventory": ("inventory",),
    "fixed_assets": ("fixed_assets_total", "fixed_assets"),
    "cip": ("construction_process_total", "construction_in_process"),
    "intangible_assets": ("intangible_assets",),
    "goodwill": ("goodwill",),
    "long_term_equity_investment": ("long_term_equity_investment",),
    "total_liabilities": ("total_debt",),
    "current_liabilities": ("current_total_debt",),
    "short_term_loans": ("short_term_loans",),
    "non_current_liab_due_1y": ("year_non_current_debt",),
    "contract_liabilities": ("contract_debt",),
    "long_term_loans": ("long_term_loan",),
    "bonds_payable": ("bonds_payable",),
    "lease_liabilities": ("lease_debt",),
    "total_equity": ("holder_equity_total",),
    "parent_equity": ("parent_holder_equity_total",),
    "minority_equity": ("minority_equity",),
    "share_capital": ("equity",),
    "undistributed_profit": ("undistributed_profits",),
}

THS_IS_MAP: dict[str, tuple[str, ...]] = {
    "total_operating_revenue": ("operating_income_total", "operating_income"),
    "operating_revenue": ("operating_income", "operating_income_total"),
    "total_operating_cost": ("operating_costs_total",),
    "operating_cost": ("operating_costs",),
    "operating_tax": ("taxes_and_surcharges",),
    "selling_expense": ("sales_fee",),
    "admin_expense": ("manage_fee",),
    "rd_expense": ("research_and_development_expenses",),
    "finance_expense": ("benefit_finance_fee",),
    "credit_impairment_loss": ("assets_impairment_loss",),
    "investment_income": ("invest_income",),
    "fair_value_change_income": ("fair_changes_income",),
    "other_income": ("other_income",),
    "asset_disposal_income": ("asset_disposal_income",),
    "operating_profit": ("operating_profit",),
    "non_operating_income": ("non_operating_income",),
    "non_operating_expense": ("non_operating_expenses",),
    "total_profit": ("profit_total",),
    "income_tax": ("income_tax_expense",),
    "net_profit": ("net_profit",),
    "parent_net_profit": ("parent_holder_net_profit",),
    "minority_interest_profit": ("minority_holder_income_loss",),
    "deducted_net_profit": ("index_deduct_holder_net_profit",),
    "basic_eps": ("basic_eps",),
    "diluted_eps": ("diluted_eps",),
}

THS_CF_MAP: dict[str, tuple[str, ...]] = {
    "sales_cash_received": ("sale_received_cash",),
    "operating_cash_inflow": ("act_cash_inflow_total",),
    "operating_cash_outflow": ("act_cash_outflow_total",),
    "operating_cash_flow": ("act_cash_flow_net",),
    "investing_cash_inflow": ("invest_cash_inflow_total",),
    "capex": ("pay_fixed_assets_etc_cash",),
    "investing_cash_outflow": ("invest_cash_outflow_total",),
    "investing_cash_flow": ("invest_cash_flow_net",),
    "financing_cash_inflow": ("financing_cash_inflow_total",),
    "dividends_paid_cash": ("pay_dividends_profits_interest_cash",),
    "financing_cash_outflow": ("financing_cash_outflow_total",),
    "financing_cash_flow": ("financing_cash_flow_net",),
    "net_cash_increase": ("cash_net_addition",),
    "ending_cash_equivalents": ("period_cash_and_equivalents_overage",),
}


def parse_financial_amount(raw_val: Any) -> Decimal | None:
    """将混杂财报数值（纯数字或带亿/万中文单位）精准解析为基准单位「元」的 Decimal。"""
    if raw_val is None or isinstance(raw_val, bool):
        return None
    if isinstance(raw_val, Decimal):
        return None if raw_val.is_nan() or raw_val.is_infinite() else raw_val
    if isinstance(raw_val, int):
        return Decimal(raw_val)
    if isinstance(raw_val, float):
        dec = Decimal(str(raw_val))
        return None if dec.is_nan() or dec.is_infinite() else dec

    text = str(raw_val).strip().replace(",", "").replace(" ", "")
    if not text or text in {"-", "--", "False", "false", "nan", "NaN", "None", "null", "NULL"}:
        return None

    multiplier = Decimal("1")
    for suffix, factor in (
        ("万亿", Decimal("1000000000000")),
        ("亿", Decimal("100000000")),
        ("万", Decimal("10000")),
    ):
        if text.endswith(suffix):
            multiplier = factor
            text = text[: -len(suffix)]
            break

    if not text:
        return None
    try:
        dec = Decimal(text) * multiplier
    except InvalidOperation:
        return None
    if dec.is_nan() or dec.is_infinite():
        return None
    return dec.quantize(FOUR_DP, rounding=ROUND_HALF_UP)


def parse_report_date(raw_val: Any) -> date | None:
    """解析 YYYY-MM-DD / YYYYMMDD / datetime 报告期或披露日（防御 pandas NaT 泄漏）。"""
    if raw_val is None:
        return None
    # NOTE: pandas.NaT 继承自 datetime，直接 isinstance(raw_val, datetime/date) 会误判为合法日期
    if type(raw_val).__name__ == "NaTType":
        return None
    if isinstance(raw_val, datetime):
        try:
            d = raw_val.date()
        except ValueError:
            return None
        return date(d.year, d.month, d.day) if 1900 <= d.year <= 2100 else None
    if isinstance(raw_val, date):
        return (
            date(raw_val.year, raw_val.month, raw_val.day) if 1900 <= raw_val.year <= 2100 else None
        )
    text = str(raw_val).strip()
    if not text or text.lower() in {"-", "--", "nan", "nat", "none", "null"}:
        return None
    compact = text[:10].replace("/", "-")
    if len(compact) == 8 and compact.isdigit():
        compact = f"{compact[:4]}-{compact[4:6]}-{compact[6:8]}"
    try:
        parsed = date.fromisoformat(compact)
    except ValueError:
        return None
    return parsed if 1900 <= parsed.year <= 2100 else None


def infer_report_type(report_date: date) -> Literal["Q1", "H1", "Q3", "FY"]:
    """按报告期截止月份推导 Q1 / H1 / Q3 / FY。"""
    month = report_date.month
    if month <= 3:
        return "Q1"
    if month <= 6:
        return "H1"
    if month <= 9:
        return "Q3"
    return "FY"


def map_org_type_to_template(raw_org_type: Any) -> ReportTemplateType:
    """将上游 ORG_TYPE 或数字编码映射为标准行业财报模板。"""
    text = str(raw_org_type or "").strip()
    if text in {"BANK", "SECURITIES", "INSURANCE", "GENERAL"}:
        return text  # type: ignore[return-value]
    if "银行" in text or text == "3":
        return "BANK"
    if "证券" in text or text == "2":
        return "SECURITIES"
    if "保险" in text or text == "1":
        return "INSURANCE"
    return "GENERAL"


_ADDITIVE_CANONICAL_KEYS: frozenset[str] = frozenset({"financial_investments"})


def map_row_to_canonical(
    row: Mapping[str, Any],
    field_map: Mapping[str, tuple[str, ...]],
) -> dict[str, str]:
    """按 Canonical 字典映射上游单期报表记录为 {canonical_key: decimal_str}。"""
    items: dict[str, str] = {}
    for canonical_key, source_keys in field_map.items():
        if canonical_key in _ADDITIVE_CANONICAL_KEYS:
            total = ZERO
            matched = False
            for src_key in source_keys:
                if src_key not in row:
                    continue
                parsed = parse_financial_amount(row.get(src_key))
                if parsed is not None:
                    total += parsed
                    matched = True
            if matched:
                items[canonical_key] = str(total.quantize(FOUR_DP, rounding=ROUND_HALF_UP))
            continue

        for src_key in source_keys:
            if src_key not in row:
                continue
            parsed = parse_financial_amount(row.get(src_key))
            if parsed is not None:
                items[canonical_key] = str(parsed)
                break
    return items


def enrich_derived_debt_items(bs_items: dict[str, str]) -> dict[str, str]:
    """在 Canonical 资产负债细目中统一补充派生有息/无息负债及权益平衡校验字段。"""
    out = dict(bs_items)
    st_loans = parse_financial_amount(out.get("short_term_loans")) or ZERO
    due_1y = parse_financial_amount(out.get("non_current_liab_due_1y")) or ZERO
    lt_loans = parse_financial_amount(out.get("long_term_loans")) or ZERO
    bonds = parse_financial_amount(out.get("bonds_payable")) or ZERO
    lease = parse_financial_amount(out.get("lease_liabilities")) or ZERO

    has_st = ("short_term_loans" in out) or ("non_current_liab_due_1y" in out)
    if "short_term_debt" not in out and has_st:
        out["short_term_debt"] = str((st_loans + due_1y).quantize(FOUR_DP, rounding=ROUND_HALF_UP))

    has_lt = ("long_term_loans" in out) or ("bonds_payable" in out) or ("lease_liabilities" in out)
    has_any_debt = has_st or has_lt
    if "interest_bearing_debt" not in out and has_any_debt:
        total_debt = st_loans + due_1y + lt_loans + bonds + lease
        out["interest_bearing_debt"] = str(total_debt.quantize(FOUR_DP, rounding=ROUND_HALF_UP))

    st_val = parse_financial_amount(out.get("short_term_debt")) or ZERO
    ib_val = parse_financial_amount(out.get("interest_bearing_debt"))
    if "long_term_debt" not in out and (has_lt or ib_val is not None):
        lt_val = max(ZERO, (ib_val if ib_val is not None else ZERO) - st_val)
        out["long_term_debt"] = str(lt_val.quantize(FOUR_DP, rounding=ROUND_HALF_UP))

    total_liab = parse_financial_amount(out.get("total_liabilities"))
    if "non_interest_liabilities" not in out and total_liab is not None:
        non_int = max(ZERO, total_liab - (ib_val or ZERO))
        out["non_interest_liabilities"] = str(non_int.quantize(FOUR_DP, rounding=ROUND_HALF_UP))

    total_eq = parse_financial_amount(out.get("total_equity"))
    minority_eq = parse_financial_amount(out.get("minority_equity"))
    parent_eq = parse_financial_amount(out.get("parent_equity"))
    if parent_eq is None and total_eq is not None:
        derived_parent = max(ZERO, total_eq - minority_eq) if minority_eq is not None else total_eq
        out["parent_equity"] = str(derived_parent.quantize(FOUR_DP, rounding=ROUND_HALF_UP))
    elif total_eq is None and parent_eq is not None:
        derived_total = parent_eq + (minority_eq or ZERO)
        out["total_equity"] = str(derived_total.quantize(FOUR_DP, rounding=ROUND_HALF_UP))
    elif minority_eq is None and total_eq is not None and parent_eq is not None:
        derived_min = max(ZERO, total_eq - parent_eq)
        out["minority_equity"] = str(derived_min.quantize(FOUR_DP, rounding=ROUND_HALF_UP))
    return out


def extract_anchor_fields(
    bs_items: Mapping[str, str],
    is_items: Mapping[str, str],
    cf_items: Mapping[str, str],
) -> dict[str, Decimal | None]:
    """从三表 Canonical 细目抽取 8 个全行业通用强类型核心规模锚点。"""
    capex_raw = parse_financial_amount(cf_items.get("capex"))
    return {
        "total_assets": parse_financial_amount(bs_items.get("total_assets")),
        "total_liabilities": parse_financial_amount(bs_items.get("total_liabilities")),
        "parent_equity": parse_financial_amount(bs_items.get("parent_equity")),
        "revenue": (
            parse_financial_amount(is_items.get("total_operating_revenue"))
            or parse_financial_amount(is_items.get("operating_revenue"))
        ),
        "parent_net_profit": parse_financial_amount(is_items.get("parent_net_profit")),
        "deducted_net_profit": parse_financial_amount(is_items.get("deducted_net_profit")),
        "operating_cash_flow": parse_financial_amount(cf_items.get("operating_cash_flow")),
        "capex": abs(capex_raw) if capex_raw is not None else None,
    }
