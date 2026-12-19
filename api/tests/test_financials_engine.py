"""财报 Canonical 映射、多口径引擎、五维体检与双环/桑基图离线单元测试。"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.modules.financials.analyzer import build_balance_structure, build_sankey_data
from app.modules.financials.canonical import (
    EM_BS_MAP,
    THS_IS_MAP,
    enrich_derived_debt_items,
    map_org_type_to_template,
    map_row_to_canonical,
    parse_financial_amount,
)
from app.modules.financials.engine import compute_financial_metrics_for_asset
from app.modules.financials.models import FinancialStatement


def _make_general_stmt(
    rdate: date,
    rtype: str,
    *,
    announce: date | None = None,
    rev: str = "1000",
    cost: str = "400",
    parent_np: str = "300",
    deducted_np: str = "280",
    ocf: str = "350",
    capex: str = "50",
    assets: str = "2000",
    liab: str = "800",
    p_eq: str = "1100",
    tot_eq: str = "1200",
    cash: str = "500",
    goodwill: str = "40",
    st_debt: str = "100",
    ib_debt: str = "200",
) -> FinancialStatement:
    bs_items = {
        "total_assets": assets,
        "current_assets": "1200",
        "cash_and_equivalents": cash,
        "accounts_receivable": "150",
        "inventory": "200",
        "fixed_assets": "300",
        "cip": "50",
        "goodwill": goodwill,
        "intangible_assets": "30",
        "total_liabilities": liab,
        "current_liabilities": "400",
        "short_term_debt": st_debt,
        "interest_bearing_debt": ib_debt,
        "total_equity": tot_eq,
        "parent_equity": p_eq,
    }
    is_items = {
        "total_operating_revenue": rev,
        "operating_cost": cost,
        "operating_tax": "50",
        "selling_expense": "60",
        "admin_expense": "40",
        "rd_expense": "30",
        "finance_expense": "-10",
        "operating_profit": "430",
        "total_profit": "430",
        "income_tax": "100",
        "net_profit": str(Decimal(parent_np) + Decimal("20")),
        "parent_net_profit": parent_np,
        "minority_interest_profit": "20",
        "deducted_net_profit": deducted_np,
    }
    cf_items = {
        "sales_cash_received": str(Decimal(rev) * Decimal("1.05")),
        "operating_cash_flow": ocf,
        "capex": capex,
    }
    return FinancialStatement(
        asset_id="600519.SSE",
        report_date=rdate,
        announce_date=announce,
        report_type=rtype,
        report_template="GENERAL",
        currency="CNY",
        total_assets=Decimal(assets),
        total_liabilities=Decimal(liab),
        parent_equity=Decimal(p_eq),
        revenue=Decimal(rev),
        parent_net_profit=Decimal(parent_np),
        deducted_net_profit=Decimal(deducted_np),
        operating_cash_flow=Decimal(ocf),
        capex=Decimal(capex),
        balance_sheet_items=bs_items,
        income_statement_items=is_items,
        cash_flow_items=cf_items,
    )


def test_canonical_amount_parsing_and_debt_enrichment() -> None:
    assert parse_financial_amount("12.50亿") == Decimal("1250000000.0000")
    assert parse_financial_amount("-45.2万") == Decimal("-452000.0000")
    assert parse_financial_amount("1,234.56") == Decimal("1234.5600")
    assert parse_financial_amount("--") is None
    assert parse_financial_amount("False") is None
    assert map_org_type_to_template("银行") == "BANK"
    assert map_org_type_to_template("通用") == "GENERAL"

    bs = enrich_derived_debt_items(
        map_row_to_canonical(
            {
                "TOTAL_ASSETS": 1000,
                "SHORT_LOAN": 100,
                "NONCURRENT_LIAB_1YEAR": 50,
                "LONG_LOAN": 200,
            },
            EM_BS_MAP,
        )
    )
    assert bs["short_term_debt"] == "150.0000"
    assert bs["interest_bearing_debt"] == "350.0000"

    ths_is = map_row_to_canonical(
        {"operating_income_total": "100.0000", "parent_holder_net_profit": "25.5"},
        THS_IS_MAP,
    )
    assert ths_is["total_operating_revenue"] == "100.0000"
    assert ths_is["parent_net_profit"] == "25.5000"


def test_single_quarter_split_boundary_and_ttm_pit_announce_date() -> None:
    # 构造 2024 Q3/FY 与 2025 Q1/Q3（刻意缺失 2025 H1 验证跨季度边界）
    s_24_q3 = _make_general_stmt(
        date(2024, 9, 30),
        "Q3",
        announce=date(2024, 10, 28),
        rev="750",
        parent_np="225",
        ocf="260",
    )
    s_24_fy = _make_general_stmt(
        date(2024, 12, 31),
        "FY",
        announce=date(2025, 3, 28),
        rev="1000",
        parent_np="300",
        ocf="350",
    )
    s_25_q1 = _make_general_stmt(
        date(2025, 3, 31),
        "Q1",
        announce=date(2025, 4, 29),
        rev="280",
        parent_np="85",
        ocf="95",
    )
    s_25_q3 = _make_general_stmt(
        date(2025, 9, 30),
        "Q3",
        announce=date(2025, 10, 30),
        rev="840",
        parent_np="260",
        ocf="300",
    )

    metrics = compute_financial_metrics_for_asset([s_24_q3, s_24_fy, s_25_q1, s_25_q3])
    by_scope_date = {(m.period_scope, m.report_date): m for m in metrics}

    # 2024 FY 单季 Q4 = 2024 FY - 2024 Q3
    q4_24 = by_scope_date[("SINGLE_Q", date(2024, 12, 31))]
    assert q4_24.revenue == Decimal("250.0000")
    assert q4_24.parent_net_profit == Decimal("75.0000")

    # 2025 Q3 因同年度 2025 H1 缺失，严禁跨年相减，单季流量置 None
    q3_25 = by_scope_date[("SINGLE_Q", date(2025, 9, 30))]
    assert q3_25.revenue is None
    assert q3_25.parent_net_profit is None

    # 2025 Q3 TTM = 2025Q3(840) + 2024FY(1000) - 2024Q3(750) = 1090
    ttm_25_q3 = by_scope_date[("TTM", date(2025, 9, 30))]
    assert ttm_25_q3.revenue == Decimal("1090.0000")
    assert ttm_25_q3.parent_net_profit == Decimal("335.0000")
    assert ttm_25_q3.announce_date == date(2025, 10, 30)


def test_dupont_health_flags_sankey_and_balance_structure() -> None:
    s_24 = _make_general_stmt(
        date(2024, 12, 31),
        "FY",
        rev="1000",
        cost="400",
        parent_np="300",
        deducted_np="280",
        ocf="350",
        goodwill="400",
        st_debt="600",
        ib_debt="900",
        cash="300",
        assets="2000",
        liab="1000",
        p_eq="900",
        tot_eq="1000",
    )
    metrics = compute_financial_metrics_for_asset([s_24])
    fy = next(m for m in metrics if m.period_scope == "FY")

    # 杜邦验证: roe = 300 / 900 = 0.333333
    assert fy.roe == Decimal("0.333333")
    assert fy.asset_turnover == Decimal("0.500000")
    assert fy.equity_multiplier == Decimal("2.222222")
    assert fy.roic is not None and fy.roic > Decimal("0")

    dims = fy.extra_metrics.get("health_dimensions")
    assert isinstance(dims, dict) and set(dims.keys()) == {
        "profitability",
        "growth",
        "cash_flow",
        "solvency",
        "quality",
    }

    flag_map = {f["code"]: f for f in fy.risk_flags}
    assert flag_map["GOODWILL_OVERHANG"]["level"] == "DANGER"
    assert flag_map["DEBT_PRESSURE"]["level"] == "DANGER"

    balance = build_balance_structure(
        report_template="GENERAL",
        total_assets=s_24.total_assets,
        total_liabilities=s_24.total_liabilities,
        parent_equity=s_24.parent_equity,
        bs_items=s_24.balance_sheet_items,
    )
    assert balance is not None
    assert len(balance["assets_slices"]) == 6
    assert len(balance["liabilities_equity_slices"]) == 5
    liab_slice_map = {s["key"]: Decimal(s["value"]) for s in balance["liabilities_equity_slices"]}
    assert liab_slice_map["non_interest_liabilities"] == Decimal("100.0000")
    assert liab_slice_map["short_term_debt"] == Decimal("600.0000")
    assert liab_slice_map["long_term_debt"] == Decimal("300.0000")

    sankey = build_sankey_data(
        report_template="GENERAL",
        revenue=s_24.revenue,
        is_items=s_24.income_statement_items,
    )
    assert sankey is not None
    assert any(link["target"] == "归母净利润" for link in sankey["links"])


def test_bank_template_disables_irrelevant_metrics_and_uses_bank_slices() -> None:
    bank_stmt = FinancialStatement(
        asset_id="600036.SSE",
        report_date=date(2025, 12, 31),
        announce_date=date(2026, 3, 25),
        report_type="FY",
        report_template="BANK",
        currency="CNY",
        total_assets=Decimal("12000"),
        total_liabilities=Decimal("10800"),
        parent_equity=Decimal("1150"),
        revenue=Decimal("340"),
        parent_net_profit=Decimal("148"),
        deducted_net_profit=Decimal("146"),
        operating_cash_flow=Decimal("210"),
        capex=Decimal("5"),
        balance_sheet_items={
            "total_assets": "12000",
            "total_liabilities": "10800",
            "total_equity": "1200",
            "parent_equity": "1150",
            "loans_and_advances": "6800",
            "financial_investments": "3500",
            "cash_and_pbc_deposits": "900",
            "interbank_deposits": "300",
            "customer_deposits": "8800",
            "interbank_liabilities": "1200",
            "bonds_payable": "400",
        },
        income_statement_items={
            "total_operating_revenue": "340",
            "net_interest_income": "215",
            "net_fee_income": "75",
            "business_and_manage_expense": "108",
            "credit_impairment_loss": "40",
            "operating_tax": "4",
            "income_tax": "35",
            "net_profit": "150",
            "parent_net_profit": "148",
            "deducted_net_profit": "146",
        },
        cash_flow_items={"operating_cash_flow": "210"},
    )
    metrics = compute_financial_metrics_for_asset([bank_stmt])
    fy = next(m for m in metrics if m.period_scope == "FY")

    assert fy.gross_margin is None
    assert fy.current_ratio is None
    assert fy.roic is None
    assert fy.free_cash_flow is None
    assert "net_interest_income_ratio" in fy.extra_metrics
    assert "loan_to_deposit_ratio" in fy.extra_metrics
    assert all(f["code"] != "HIGH_CASH_HIGH_DEBT" for f in fy.risk_flags)

    balance = build_balance_structure(
        report_template="BANK",
        total_assets=bank_stmt.total_assets,
        total_liabilities=bank_stmt.total_liabilities,
        parent_equity=bank_stmt.parent_equity,
        bs_items=bank_stmt.balance_sheet_items,
    )
    assert balance is not None
    assert any(s["key"] == "loans_and_advances" for s in balance["assets_slices"])
    assert any(s["key"] == "customer_deposits" for s in balance["liabilities_equity_slices"])
    liab_keys = {s["key"]: Decimal(s["value"]) for s in balance["liabilities_equity_slices"]}
    assert liab_keys["parent_equity"] == Decimal("1150.0000")
    assert liab_keys["minority_equity"] == Decimal("50.0000")


def test_balance_structure_full_asset_coverage_and_insurance_equity_fallback() -> None:
    """验证一般工商全量叶子资产对齐总资产，且保险/无归母权益时准确反推不误归少数股东。"""
    bs_general = enrich_derived_debt_items(
        {
            "total_assets": "1000",
            "cash_and_equivalents": "100",
            "financial_investments": "120",
            "accounts_receivable": "80",
            "notes_receivable": "20",
            "prepayments": "50",
            "inventory": "130",
            "fixed_assets": "150",
            "cip": "30",
            "goodwill": "40",
            "intangible_assets": "20",
            "long_term_equity_investment": "160",
            "total_liabilities": "400",
            "short_term_loans": "60",
            "long_term_loans": "140",
            "total_equity": "600",
            "parent_equity": "550",
        }
    )
    assert bs_general["long_term_debt"] == "140.0000"
    assert bs_general["non_interest_liabilities"] == "200.0000"
    assert bs_general["minority_equity"] == "50.0000"

    bal_gen = build_balance_structure(
        report_template="GENERAL",
        total_assets=Decimal("1000"),
        total_liabilities=Decimal("400"),
        parent_equity=Decimal("550"),
        bs_items=bs_general,
    )
    assert bal_gen is not None
    gen_asset_map = {s["key"]: s for s in bal_gen["assets_slices"]}
    assert gen_asset_map["financial_investments"]["value"] == "120.0000"
    assert gen_asset_map["prepayments"]["value"] == "50.0000"
    assert gen_asset_map["long_term_equity_investment"]["value"] == "160.0000"
    assert gen_asset_map["accounts_receivable"]["label"] == "应收账款及票据"
    assert gen_asset_map["other_assets"]["value"] == "100.0000"
    assert sum(Decimal(s["value"]) for s in bal_gen["assets_slices"]) == Decimal("1000.0000")
    assert all(s.get("composition") for s in bal_gen["assets_slices"])
    assert all(s.get("composition") for s in bal_gen["liabilities_equity_slices"])

    # 保险公司缺省 parent_equity 仅提供 total_equity 与 minority_equity 时，反推归母权益
    ins_bal = build_balance_structure(
        report_template="INSURANCE",
        total_assets=Decimal("3000"),
        total_liabilities=Decimal("2600"),
        parent_equity=None,
        bs_items={
            "total_assets": "3000",
            "total_liabilities": "2600",
            "total_equity": "400",
            "minority_equity": "30",
            "financial_investments": "750",
            "cash_and_equivalents": "65",
        },
    )
    assert ins_bal is not None
    ins_liab_map = {s["key"]: Decimal(s["value"]) for s in ins_bal["liabilities_equity_slices"]}
    assert ins_liab_map["parent_equity"] == Decimal("370.0000")
    assert ins_liab_map["minority_equity"] == Decimal("30.0000")
    ins_asset_map = {s["key"]: Decimal(s["value"]) for s in ins_bal["assets_slices"]}
    assert ins_asset_map["financial_investments"] == Decimal("750.0000")

    # 金融模板部分费用为 0 时不得产生孤立桑基节点
    ins_sankey = build_sankey_data(
        report_template="INSURANCE",
        revenue=Decimal("1000"),
        is_items={
            "total_operating_revenue": "1000",
            "business_and_manage_expense": "0",
            "credit_impairment_loss": "0",
            "operating_tax": "10",
            "income_tax": "0",
            "parent_net_profit": "200",
        },
    )
    assert ins_sankey is not None
    used_nodes = {lk["source"] for lk in ins_sankey["links"]} | {
        lk["target"] for lk in ins_sankey["links"]
    }
    node_names = {nd["name"] for nd in ins_sankey["nodes"]}
    assert node_names == used_nodes
    assert "业务及管理费" not in node_names
    assert "信用减值损失" not in node_names


def test_v2_engine_calibrations_and_objective_metrics() -> None:
    """验证 v2 数据科学口径校准：杜邦闭合、净现金 ROIC、跨零守卫、TTM/累计天数及金融回退。"""
    # 1. 杜邦严格闭合 + 净现金 ROIC 可算 + DPO/CCC/Sloan + 3Y CAGR + CUMULATIVE 90天
    stmts_general = [
        _make_general_stmt(date(2022, 12, 31), "FY", rev="800", cost="400", parent_np="100"),
        _make_general_stmt(date(2024, 12, 31), "FY", rev="1000", cost="500", parent_np="160"),
        _make_general_stmt(
            date(2025, 3, 31),
            "Q1",
            rev="250",
            cost="125",
            parent_np="45",
            cash="2500",
            ib_debt="200",
            assets="3000",
            tot_eq="1200",
            p_eq="1000",
        ),
        _make_general_stmt(
            date(2025, 12, 31),
            "FY",
            rev="1064.8",
            cost="520",
            parent_np="219.7",
            cash="2600",
            ib_debt="200",
            assets="3200",
            tot_eq="1400",
            p_eq="1200",
        ),
    ]
    # 补齐应付账款与合同负债验证 DPO / CCC
    for st in stmts_general:
        assert st.balance_sheet_items is not None
        st.balance_sheet_items["accounts_payable"] = "180"
        st.balance_sheet_items["contract_liabilities"] = "100"

    # 模拟 2026 Q1 测 CUMULATIVE 90 天
    s26_q1 = _make_general_stmt(
        date(2026, 3, 31),
        "Q1",
        rev="300",
        cost="150",
        parent_np="60",
        cash="2800",
        ib_debt="150",
        assets="3300",
        tot_eq="1500",
        p_eq="1300",
    )
    assert s26_q1.balance_sheet_items is not None
    s26_q1.balance_sheet_items["accounts_payable"] = "200"
    stmts_general.append(s26_q1)

    metrics = compute_financial_metrics_for_asset(stmts_general)
    by_key = {(m.period_scope, m.report_date): m for m in metrics}

    fy25 = by_key[("FY", date(2025, 12, 31))]
    assert fy25.formula_version == 2
    # 净现金企业（cash 2600 > eq 1400 + ib 200）ROIC 仍可稳健计算
    assert fy25.roic is not None and fy25.roic > Decimal("0")
    # 杜邦严格闭合：parent_net_margin * asset_turnover * equity_multiplier == roe
    pnm = Decimal(fy25.extra_metrics["parent_net_margin"])
    assert fy25.roe is not None
    assert fy25.asset_turnover is not None
    assert fy25.equity_multiplier is not None
    assert abs(pnm * fy25.asset_turnover * fy25.equity_multiplier - fy25.roe) < Decimal("0.0001")
    # 3Y CAGR：(1064.8/800)^(1/3) - 1 ≈ 10%
    assert abs(Decimal(fy25.extra_metrics["revenue_cagr_3y"]) - Decimal("0.10")) < Decimal("0.001")
    assert "sloan_accrual_ratio" in fy25.extra_metrics
    assert "payable_turnover_days" in fy25.extra_metrics
    assert "cash_conversion_cycle" in fy25.extra_metrics
    assert "net_cash" in fy25.extra_metrics
    assert Decimal(fy25.extra_metrics["net_cash"]) == Decimal("2400.0000")

    # CUMULATIVE Q1 使用 90 天而非 365 天
    cum_26q1 = by_key[("CUMULATIVE", date(2026, 3, 31))]
    # avg_inv = 200, op_cost = 150, days = 90 => DIO = 120.00
    assert Decimal(cum_26q1.extra_metrics["inventory_turnover_days"]) == Decimal("120.00")

    # 2. 跨零归母净资产：ROE / 权益乘数置 None，ROA 仍正常
    neg_eq = _make_general_stmt(date(2024, 12, 31), "FY", p_eq="-50", tot_eq="-30", assets="1000")
    pos_eq = _make_general_stmt(date(2025, 12, 31), "FY", p_eq="100", tot_eq="120", assets="1000")
    cross_metrics = compute_financial_metrics_for_asset([neg_eq, pos_eq])
    fy_cross = next(
        m for m in cross_metrics if m.period_scope == "FY" and m.report_date == date(2025, 12, 31)
    )
    assert fy_cross.roe is None
    assert fy_cross.equity_multiplier is None
    assert Decimal(fy_cross.extra_metrics["roa"]) > Decimal("0")

    # 3. 金融模板：缺 net_interest_income 与 business_and_manage_expense 时自动回退
    bank_fallback = FinancialStatement(
        asset_id="600036.SSE",
        report_date=date(2025, 12, 31),
        report_type="FY",
        report_template="BANK",
        currency="CNY",
        total_assets=Decimal("10000"),
        total_liabilities=Decimal("9000"),
        parent_equity=Decimal("950"),
        revenue=Decimal("300"),
        parent_net_profit=Decimal("120"),
        balance_sheet_items={
            "total_assets": "10000",
            "total_liabilities": "9000",
            "parent_equity": "950",
            "minority_equity": "50",
            "loans_and_advances": "6000",
            "customer_deposits": "8000",
        },
        income_statement_items={
            "total_operating_revenue": "300",
            "interest_income": "320",
            "interest_expense": "120",
            "admin_expense": "90",
            "net_profit": "125",
            "parent_net_profit": "120",
        },
    )
    b_metrics = compute_financial_metrics_for_asset([bank_fallback])
    b_fy = next(m for m in b_metrics if m.period_scope == "FY")
    assert Decimal(b_fy.extra_metrics["net_interest_income_ratio"]) == Decimal("0.666667")
    assert Decimal(b_fy.extra_metrics["cost_to_income_ratio"]) == Decimal("0.300000")
