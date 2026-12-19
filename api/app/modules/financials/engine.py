"""全链路 Decimal 财务多口径合成（FY / SINGLE_Q / TTM / CUMULATIVE）与指标引擎。"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.modules.financials.analyzer import evaluate_health_and_flags
from app.modules.financials.canonical import parse_financial_amount
from app.modules.financials.models import FinancialMetric, FinancialStatement

FORMULA_VERSION = 2

ZERO = Decimal("0")
ONE = Decimal("1")
TWO = Decimal("2")
FOUR_DP = Decimal("0.0001")
SIX_DP = Decimal("0.000001")
TWO_DP = Decimal("0.01")

_QUARTER_INDEX: dict[str, int] = {"Q1": 1, "H1": 2, "Q3": 3, "FY": 4}
_PREV_IN_YEAR: dict[str, str] = {"H1": "Q1", "Q3": "H1", "FY": "Q3"}
_FINANCIAL_TEMPLATES: frozenset[str] = frozenset({"BANK", "SECURITIES", "INSURANCE"})

_FLOW_ITEM_KEYS: tuple[str, ...] = (
    "total_operating_revenue",
    "operating_revenue",
    "operating_cost",
    "operating_tax",
    "selling_expense",
    "admin_expense",
    "rd_expense",
    "finance_expense",
    "interest_income",
    "interest_expense",
    "investment_income",
    "operating_profit",
    "total_profit",
    "income_tax",
    "net_profit",
    "parent_net_profit",
    "minority_interest_profit",
    "deducted_net_profit",
    "net_interest_income",
    "net_fee_income",
    "earned_premiums",
    "business_and_manage_expense",
    "credit_impairment_loss",
    "sales_cash_received",
    "operating_cash_flow",
    "investing_cash_flow",
    "financing_cash_flow",
    "capex",
)


@dataclass(slots=True)
class ScopeSnapshot:
    """单个报告期在特定观察口径下合成后的流量与存量快照。"""

    statement: FinancialStatement
    period_scope: str
    announce_date: date | None
    flows: dict[str, Decimal]
    stocks: dict[str, Decimal]


def _q4(val: Decimal) -> Decimal:
    return val.quantize(FOUR_DP, rounding=ROUND_HALF_UP)


def _q6(val: Decimal) -> Decimal:
    return val.quantize(SIX_DP, rounding=ROUND_HALF_UP)


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _safe_div(num: Decimal | None, den: Decimal | None) -> Decimal | None:
    if num is None or den is None or den <= ZERO:
        return None
    return num / den


def _extract_raw_flows(stmt: FinancialStatement) -> dict[str, Decimal]:
    flows: dict[str, Decimal] = {}
    is_map = stmt.income_statement_items or {}
    cf_map = stmt.cash_flow_items or {}

    for key in _FLOW_ITEM_KEYS:
        raw = is_map.get(key) if key in is_map else cf_map.get(key)
        val = parse_financial_amount(raw)
        if val is not None:
            flows[key] = val

    if stmt.revenue is not None:
        flows["total_operating_revenue"] = stmt.revenue
    if stmt.parent_net_profit is not None:
        flows["parent_net_profit"] = stmt.parent_net_profit
    if stmt.deducted_net_profit is not None:
        flows["deducted_net_profit"] = stmt.deducted_net_profit
    if stmt.operating_cash_flow is not None:
        flows["operating_cash_flow"] = stmt.operating_cash_flow
    if stmt.capex is not None:
        flows["capex"] = stmt.capex

    if stmt.report_template in _FINANCIAL_TEMPLATES:
        if (
            "net_interest_income" not in flows
            and "interest_income" in flows
            and "interest_expense" in flows
        ):
            flows["net_interest_income"] = flows["interest_income"] - flows["interest_expense"]
        if "business_and_manage_expense" not in flows and "admin_expense" in flows:
            flows["business_and_manage_expense"] = flows["admin_expense"]
    return flows


def _extract_raw_stocks(stmt: FinancialStatement) -> dict[str, Decimal]:
    stocks: dict[str, Decimal] = {}
    bs_map = stmt.balance_sheet_items or {}
    for key, raw in bs_map.items():
        val = parse_financial_amount(raw)
        if val is not None:
            stocks[key] = val

    if stmt.total_assets is not None:
        stocks["total_assets"] = stmt.total_assets
    if stmt.total_liabilities is not None:
        stocks["total_liabilities"] = stmt.total_liabilities
    if stmt.parent_equity is not None:
        stocks["parent_equity"] = stmt.parent_equity

    # 双向反推补齐归母权益 / 所有者权益合计 / 少数股东权益
    tot_eq = stocks.get("total_equity")
    par_eq = stocks.get("parent_equity")
    min_eq = stocks.get("minority_equity")
    if par_eq is None and tot_eq is not None:
        par_eq = max(ZERO, tot_eq - min_eq) if min_eq is not None else tot_eq
        stocks["parent_equity"] = par_eq
    elif tot_eq is None and par_eq is not None:
        tot_eq = par_eq + (min_eq or ZERO)
        stocks["total_equity"] = tot_eq
    elif min_eq is None and tot_eq is not None and par_eq is not None:
        stocks["minority_equity"] = max(ZERO, tot_eq - par_eq)

    # 兼容历史已入库记录补齐派生有息债
    st_loans = stocks.get("short_term_loans")
    due_1y = stocks.get("non_current_liab_due_1y")
    if "short_term_debt" not in stocks and (st_loans is not None or due_1y is not None):
        stocks["short_term_debt"] = (st_loans or ZERO) + (due_1y or ZERO)
    if "interest_bearing_debt" not in stocks and any(
        k in stocks
        for k in (
            "short_term_loans",
            "non_current_liab_due_1y",
            "long_term_loans",
            "bonds_payable",
            "lease_liabilities",
        )
    ):
        stocks["interest_bearing_debt"] = (
            (st_loans or ZERO)
            + (due_1y or ZERO)
            + (stocks.get("long_term_loans") or ZERO)
            + (stocks.get("bonds_payable") or ZERO)
            + (stocks.get("lease_liabilities") or ZERO)
        )
    return stocks


def _subtract_flows(curr: Mapping[str, Decimal], prev: Mapping[str, Decimal]) -> dict[str, Decimal]:
    result: dict[str, Decimal] = {}
    for key, curr_val in curr.items():
        if key in prev:
            diff = curr_val - prev[key]
            if key == "capex":
                diff = max(ZERO, diff)
            result[key] = diff
    return result


def _sum_flows(items: Sequence[Mapping[str, Decimal]]) -> dict[str, Decimal]:
    if not items:
        return {}
    result: dict[str, Decimal] = {}
    all_keys: set[str] = set()
    for it in items:
        all_keys.update(it.keys())
    for key in all_keys:
        if all(key in it for it in items):
            result[key] = sum((it[key] for it in items), ZERO)
    return result


def _max_announce_date(stmts: Sequence[FinancialStatement]) -> date | None:
    dates = [s.announce_date for s in stmts if s.announce_date is not None]
    return max(dates) if dates else None


def _quarter_seq(stmt: FinancialStatement) -> int:
    return stmt.report_date.year * 4 + _QUARTER_INDEX.get(stmt.report_type, 4)


def build_scope_snapshots(
    statements: Sequence[FinancialStatement],
) -> dict[str, list[ScopeSnapshot]]:
    """从累计口径原始财报确定性合成 CUMULATIVE / FY / SINGLE_Q / TTM 四种观察视图。

    1. 公式与口径：SINGLE_Q 严格同年度内递减；TTM 非年报优先 `当期+上年FY-上年同期`，
       缺失时回退为连续 4 个单季求和，并取所涉各期最晚 announce_date 防未来函数；
    2. 边界处理：缺失前置报告期时单季/TTM 流量返回空字典（仅保留期末存量）；
    3. 适用模板：全模板通用（GENERAL / BANK / SECURITIES / INSURANCE）。
    """
    ordered = sorted(statements, key=lambda s: s.report_date)
    by_year_type: dict[tuple[int, str], FinancialStatement] = {
        (s.report_date.year, s.report_type): s for s in ordered
    }
    raw_flows_by_date: dict[date, dict[str, Decimal]] = {
        s.report_date: _extract_raw_flows(s) for s in ordered
    }
    raw_stocks_by_date: dict[date, dict[str, Decimal]] = {
        s.report_date: _extract_raw_stocks(s) for s in ordered
    }

    cumulative_snaps: list[ScopeSnapshot] = []
    fy_snaps: list[ScopeSnapshot] = []
    single_q_snaps: list[ScopeSnapshot] = []
    single_q_by_seq: dict[int, ScopeSnapshot] = {}

    for s in ordered:
        rdate = s.report_date
        rf = raw_flows_by_date[rdate]
        rs = raw_stocks_by_date[rdate]

        cumulative_snaps.append(
            ScopeSnapshot(
                statement=s,
                period_scope="CUMULATIVE",
                announce_date=s.announce_date,
                flows=rf,
                stocks=rs,
            )
        )
        if s.report_type == "FY":
            fy_snaps.append(
                ScopeSnapshot(
                    statement=s,
                    period_scope="FY",
                    announce_date=s.announce_date,
                    flows=rf,
                    stocks=rs,
                )
            )

        q_flows: dict[str, Decimal] = {}
        if s.report_type == "Q1":
            q_flows = dict(rf)
        else:
            prev_type = _PREV_IN_YEAR.get(s.report_type)
            prev_stmt = by_year_type.get((rdate.year, prev_type)) if prev_type else None
            if prev_stmt is not None:
                q_flows = _subtract_flows(rf, raw_flows_by_date[prev_stmt.report_date])

        sq_snap = ScopeSnapshot(
            statement=s,
            period_scope="SINGLE_Q",
            announce_date=s.announce_date,
            flows=q_flows,
            stocks=rs,
        )
        single_q_snaps.append(sq_snap)
        if q_flows:
            single_q_by_seq[_quarter_seq(s)] = sq_snap

    ttm_snaps: list[ScopeSnapshot] = []
    for s in ordered:
        rdate = s.report_date
        rs = raw_stocks_by_date[rdate]
        rf = raw_flows_by_date[rdate]
        ttm_flows: dict[str, Decimal] = {}
        ttm_announce: date | None = s.announce_date

        if s.report_type == "FY":
            ttm_flows = dict(rf)
            ttm_announce = s.announce_date
        else:
            prev_year = rdate.year - 1
            prev_fy = by_year_type.get((prev_year, "FY"))
            prev_same = by_year_type.get((prev_year, s.report_type))
            if prev_fy is not None and prev_same is not None:
                f_fy = raw_flows_by_date[prev_fy.report_date]
                f_same = raw_flows_by_date[prev_same.report_date]
                for key, curr_val in rf.items():
                    if key in f_fy and key in f_same:
                        val = curr_val + f_fy[key] - f_same[key]
                        if key == "capex":
                            val = max(ZERO, val)
                        ttm_flows[key] = val
                ttm_announce = _max_announce_date((s, prev_fy, prev_same))
            else:
                seq = _quarter_seq(s)
                window = [single_q_by_seq.get(seq - offset) for offset in range(4)]
                if all(item is not None and item.flows for item in window):
                    valid_window = [item for item in window if item is not None]
                    ttm_flows = _sum_flows([item.flows for item in valid_window])
                    ttm_announce = _max_announce_date([item.statement for item in valid_window])

        ttm_snaps.append(
            ScopeSnapshot(
                statement=s,
                period_scope="TTM",
                announce_date=ttm_announce,
                flows=ttm_flows,
                stocks=rs,
            )
        )

    return {
        "CUMULATIVE": cumulative_snaps,
        "FY": fy_snaps,
        "SINGLE_Q": single_q_snaps,
        "TTM": ttm_snaps,
    }


def _avg_stock(curr: ScopeSnapshot, prev: ScopeSnapshot | None, key: str) -> Decimal | None:
    c_val = curr.stocks.get(key)
    if c_val is None:
        return None
    if prev is None:
        return c_val
    p_val = prev.stocks.get(key)
    if p_val is None:
        return c_val
    return (c_val + p_val) / TWO


def _avg_positive_stock(
    curr: ScopeSnapshot, prev: ScopeSnapshot | None, key: str
) -> Decimal | None:
    """计算期初期末平均正值权益/资本（任一端 <= 0 时返回 None，防跨零分母失真）。"""
    c_val = curr.stocks.get(key)
    if c_val is None or c_val <= ZERO:
        return None
    if prev is None:
        return c_val
    p_val = prev.stocks.get(key)
    if p_val is None:
        return c_val
    if p_val <= ZERO:
        return None
    return (c_val + p_val) / TWO


def _period_days(period_scope: str, report_type: str) -> Decimal:
    """返回与流量窗口精确匹配的周转天数基数。"""
    if period_scope == "SINGLE_Q":
        return Decimal("90")
    if period_scope == "CUMULATIVE":
        return {
            "Q1": Decimal("90"),
            "H1": Decimal("180"),
            "Q3": Decimal("270"),
            "FY": Decimal("365"),
        }.get(report_type, Decimal("365"))
    return Decimal("365")


def _find_balance_begin_snapshot(
    snap: ScopeSnapshot,
    by_year_type: Mapping[tuple[int, str], ScopeSnapshot],
    prev_seq_snap: ScopeSnapshot | None,
) -> ScopeSnapshot | None:
    """TTM 优先取上年同期对齐 4 季窗口；FY/CUMULATIVE 取上年年末；SINGLE_Q 取上季末。"""
    rdate = snap.statement.report_date
    rtype = snap.statement.report_type
    if snap.period_scope == "TTM":
        same_prev = by_year_type.get((rdate.year - 1, rtype))
        return same_prev if same_prev is not None else by_year_type.get((rdate.year - 1, "FY"))
    if rtype == "FY" or snap.period_scope in {"FY", "CUMULATIVE"}:
        return by_year_type.get((rdate.year - 1, "FY"))
    return prev_seq_snap


def _compute_single_metric_row(
    *,
    snap: ScopeSnapshot,
    prev_yoy: ScopeSnapshot | None,
    prev_3y: ScopeSnapshot | None,
    prev_qoq: ScopeSnapshot | None,
    begin_stock_snap: ScopeSnapshot | None,
) -> FinancialMetric:
    """根据当前期口径快照与基准期快照计算全部衍生指标与 30 秒体检结果。

    1. 公式与口径：按 docs/modules/financials/calculations.md 计算杜邦、ROIC、现金流与周转天数；
    2. 边界处理：除数为零或负数、基准期亏损时返回 None；金融模板禁用指标强制置 None；
    3. 适用模板：GENERAL / BANK / SECURITIES / INSURANCE。
    """
    stmt = snap.statement
    tmpl = stmt.report_template
    is_financial = tmpl in _FINANCIAL_TEMPLATES
    flows = snap.flows
    stocks = snap.stocks

    revenue = flows.get("total_operating_revenue") or flows.get("operating_revenue")
    op_cost = flows.get("operating_cost")
    parent_np = flows.get("parent_net_profit")
    deducted_np = flows.get("deducted_net_profit")
    net_np = flows.get("net_profit") or parent_np
    ocf = flows.get("operating_cash_flow")
    capex = flows.get("capex")

    fcf: Decimal | None = None
    if not is_financial and ocf is not None and capex is not None:
        fcf = ocf - capex

    # 同比 YoY（基准 <= 0 置 None）
    rev_yoy: Decimal | None = None
    profit_yoy: Decimal | None = None
    recv_yoy: Decimal | None = None
    inv_yoy: Decimal | None = None
    if prev_yoy is not None:
        p_rev = prev_yoy.flows.get("total_operating_revenue") or prev_yoy.flows.get(
            "operating_revenue"
        )
        if revenue is not None and p_rev is not None and p_rev > ZERO:
            rev_yoy = _q6((revenue / p_rev) - ONE)
        p_np = prev_yoy.flows.get("parent_net_profit")
        if parent_np is not None and p_np is not None and p_np > ZERO:
            profit_yoy = _q6((parent_np / p_np) - ONE)
        c_recv = stocks.get("accounts_receivable")
        p_recv = prev_yoy.stocks.get("accounts_receivable")
        if c_recv is not None and p_recv is not None and p_recv > ZERO:
            recv_yoy = _q6((c_recv / p_recv) - ONE)
        c_inv = stocks.get("inventory")
        p_inv = prev_yoy.stocks.get("inventory")
        if c_inv is not None and p_inv is not None and p_inv > ZERO:
            inv_yoy = _q6((c_inv / p_inv) - ONE)

    # 盈利能力与杜邦三因子
    gross_margin: Decimal | None = None
    if not is_financial and revenue is not None and revenue > ZERO and op_cost is not None:
        gross_margin = _q6((revenue - op_cost) / revenue)

    net_margin = (
        _q6(net_np / revenue) if (net_np is not None and revenue and revenue > ZERO) else None
    )

    avg_p_eq = _avg_positive_stock(snap, begin_stock_snap, "parent_equity")
    avg_assets = _avg_stock(snap, begin_stock_snap, "total_assets")
    roe_raw = _safe_div(parent_np, avg_p_eq)
    roe = _q6(roe_raw) if roe_raw is not None else None
    turnover_raw = _safe_div(revenue, avg_assets)
    asset_turnover = _q6(turnover_raw) if turnover_raw is not None else None
    em_raw = _safe_div(avg_assets, avg_p_eq)
    equity_multiplier = _q6(em_raw) if em_raw is not None else None

    # ROIC = NOPAT / 平均投入资本（A股稳健口径：IC = 所有者权益 + 总有息负债，不暴力扣全额现金）
    roic: Decimal | None = None
    if not is_financial:
        op_profit = flows.get("operating_profit")
        int_exp_raw = flows.get("interest_expense")
        if int_exp_raw is None:
            int_exp = max(ZERO, flows.get("finance_expense") or ZERO)
        else:
            int_exp = max(ZERO, int_exp_raw)
        tot_profit = flows.get("total_profit")
        inc_tax = flows.get("income_tax")
        eff_tax = Decimal("0.25")
        if tot_profit is not None and tot_profit > ZERO and inc_tax is not None:
            raw_tax = inc_tax / tot_profit
            if ZERO <= raw_tax <= Decimal("0.40"):
                eff_tax = raw_tax

        def _invested_cap(sp: ScopeSnapshot | None) -> Decimal | None:
            if sp is None:
                return None
            eq = sp.stocks.get("total_equity") or sp.stocks.get("parent_equity")
            if eq is None:
                return None
            ib = sp.stocks.get("interest_bearing_debt") or ZERO
            return eq + ib

        curr_ic = _invested_cap(snap)
        prev_ic = _invested_cap(begin_stock_snap)
        avg_ic: Decimal | None = None
        if curr_ic is not None and curr_ic > ZERO:
            if prev_ic is not None and prev_ic <= ZERO:
                avg_ic = None
            elif prev_ic is not None:
                avg_ic = (curr_ic + prev_ic) / TWO
            else:
                avg_ic = curr_ic
        if op_profit is not None and avg_ic is not None and avg_ic > ZERO:
            ebit = op_profit + int_exp
            nopat = ebit * (ONE - eff_tax)
            roic = _q6(nopat / avg_ic)

    # 偿债与质量
    total_assets = stocks.get("total_assets")
    total_liab = stocks.get("total_liabilities")
    total_eq = stocks.get("total_equity") or stocks.get("parent_equity")
    curr_assets = stocks.get("current_assets")
    curr_liab = stocks.get("current_liabilities")
    inventory = stocks.get("inventory")
    cash_val = stocks.get("cash_and_equivalents")
    st_debt = stocks.get("short_term_debt")
    ib_debt = stocks.get("interest_bearing_debt")
    goodwill = stocks.get("goodwill") or ZERO

    debt_to_asset = (
        _q6(total_liab / total_assets)
        if (total_liab is not None and total_assets is not None and total_assets > ZERO)
        else None
    )
    ocf_to_net_profit = (
        _q6(ocf / net_np) if (ocf is not None and net_np is not None and net_np > ZERO) else None
    )
    goodwill_to_equity = (
        _q6(goodwill / total_eq) if (total_eq is not None and total_eq > ZERO) else None
    )
    current_ratio = (
        _q6(curr_assets / curr_liab)
        if (
            not is_financial
            and curr_assets is not None
            and curr_liab is not None
            and curr_liab > ZERO
        )
        else None
    )

    # 扩展客观五维指标 extra_metrics
    extra: dict[str, Any] = {}
    if revenue is not None and revenue > ZERO:
        if parent_np is not None:
            extra["parent_net_margin"] = str(_q6(parent_np / revenue))
        if deducted_np is not None:
            extra["deducted_net_margin"] = str(_q6(deducted_np / revenue))
    if parent_np is not None and net_np is not None and net_np > ZERO:
        extra["parent_profit_ratio"] = str(_q6(parent_np / net_np))
    if deducted_np is not None and parent_np is not None and parent_np > ZERO:
        extra["deducted_to_parent_ratio"] = str(_q6(deducted_np / parent_np))
    if net_np is not None and avg_assets is not None and avg_assets > ZERO:
        extra["roa"] = str(_q6(net_np / avg_assets))
        if ocf is not None:
            extra["sloan_accrual_ratio"] = str(_q6((net_np - ocf) / avg_assets))
    if capex is not None and ocf is not None and ocf > ZERO:
        extra["capex_to_ocf"] = str(_q6(capex / ocf))
    if (inv_cf := flows.get("investing_cash_flow")) is not None:
        extra["investing_cash_flow"] = str(_q4(inv_cf))
    if (fin_cf := flows.get("financing_cash_flow")) is not None:
        extra["financing_cash_flow"] = str(_q4(fin_cf))
    if ib_debt is not None and total_assets is not None and total_assets > ZERO:
        extra["interest_bearing_debt_ratio"] = str(_q6(ib_debt / total_assets))
    if recv_yoy is not None:
        extra["receivable_yoy"] = str(recv_yoy)
    if inv_yoy is not None:
        extra["inventory_yoy"] = str(inv_yoy)

    # 3年复合增速（仅 FY / TTM 且基期与当期皆 > 0）
    if snap.period_scope in {"FY", "TTM"} and prev_3y is not None:
        b_rev = prev_3y.flows.get("total_operating_revenue") or prev_3y.flows.get(
            "operating_revenue"
        )
        if revenue is not None and revenue > ZERO and b_rev is not None and b_rev > ZERO:
            cagr_rev = (float(revenue / b_rev) ** (1.0 / 3.0)) - 1.0
            extra["revenue_cagr_3y"] = str(_q6(Decimal(str(cagr_rev))))
        b_np = prev_3y.flows.get("parent_net_profit")
        if parent_np is not None and parent_np > ZERO and b_np is not None and b_np > ZERO:
            cagr_np = (float(parent_np / b_np) ** (1.0 / 3.0)) - 1.0
            extra["profit_cagr_3y"] = str(_q6(Decimal(str(cagr_np))))

    if not is_financial:
        if curr_assets is not None and curr_liab is not None and curr_liab > ZERO:
            quick_num = curr_assets - (inventory or ZERO)
            extra["quick_ratio"] = str(_q6(quick_num / curr_liab))
        if cash_val is not None:
            extra["net_cash"] = str(_q4(cash_val - (ib_debt or ZERO)))
        if cash_val is not None and st_debt is not None and st_debt > ZERO:
            extra["cash_to_short_debt"] = str(_q6(cash_val / st_debt))
        sales_cash = flows.get("sales_cash_received")
        if sales_cash is not None and revenue is not None and revenue > ZERO:
            extra["cash_to_revenue"] = str(_q6(sales_cash / revenue))
        rd_exp = flows.get("rd_expense")
        sell_e = flows.get("selling_expense")
        adm_e = flows.get("admin_expense")
        fin_e = flows.get("finance_expense")
        if revenue is not None and revenue > ZERO:
            if sell_e is not None:
                extra["selling_expense_ratio"] = str(_q6(sell_e / revenue))
            if adm_e is not None:
                extra["admin_expense_ratio"] = str(_q6(adm_e / revenue))
            if rd_exp is not None:
                extra["rd_expense_ratio"] = str(_q6(rd_exp / revenue))
            if fin_e is not None:
                extra["finance_expense_ratio"] = str(_q6(fin_e / revenue))
            if any(x is not None for x in (sell_e, adm_e, rd_exp, fin_e)):
                period_sum = (sell_e or ZERO) + (adm_e or ZERO) + (rd_exp or ZERO) + (fin_e or ZERO)
                extra["period_expense_ratio"] = str(_q6(period_sum / revenue))
            contract_l = stocks.get("contract_liabilities")
            if contract_l is not None:
                extra["contract_liab_to_revenue"] = str(_q6(contract_l / revenue))

        days = _period_days(snap.period_scope, stmt.report_type)
        dio_val: Decimal | None = None
        dso_val: Decimal | None = None
        dpo_val: Decimal | None = None
        avg_inv = _avg_stock(snap, begin_stock_snap, "inventory")
        if avg_inv is not None and op_cost is not None and op_cost > ZERO:
            dio_val = _q2((avg_inv * days) / op_cost)
            extra["inventory_turnover_days"] = str(dio_val)
        avg_recv = _avg_stock(snap, begin_stock_snap, "accounts_receivable")
        if avg_recv is not None and revenue is not None and revenue > ZERO:
            dso_val = _q2((avg_recv * days) / revenue)
            extra["receivable_turnover_days"] = str(dso_val)
        avg_pay = _avg_stock(snap, begin_stock_snap, "accounts_payable")
        if avg_pay is not None and op_cost is not None and op_cost > ZERO:
            dpo_val = _q2((avg_pay * days) / op_cost)
            extra["payable_turnover_days"] = str(dpo_val)
        if dso_val is not None and dpo_val is not None:
            extra["cash_conversion_cycle"] = str(_q2((dio_val or ZERO) + dso_val - dpo_val))
    else:
        net_int = flows.get("net_interest_income")
        bm_exp = flows.get("business_and_manage_expense")
        if net_int is not None and revenue is not None and revenue > ZERO:
            net_int_ratio = _q6(net_int / revenue)
            extra["net_interest_income_ratio"] = str(net_int_ratio)
            extra["non_interest_income_ratio"] = str(_q6(ONE - net_int_ratio))
        if bm_exp is not None and revenue is not None and revenue > ZERO:
            extra["cost_to_income_ratio"] = str(_q6(bm_exp / revenue))
        loans = stocks.get("loans_and_advances")
        deposits = stocks.get("customer_deposits")
        if loans is not None and deposits is not None and deposits > ZERO:
            extra["loan_to_deposit_ratio"] = str(_q6(loans / deposits))

    if snap.period_scope == "SINGLE_Q" and prev_qoq is not None:
        q_rev = prev_qoq.flows.get("total_operating_revenue") or prev_qoq.flows.get(
            "operating_revenue"
        )
        if revenue is not None and q_rev is not None and q_rev > ZERO:
            extra["revenue_qoq"] = str(_q6((revenue / q_rev) - ONE))
        q_np = prev_qoq.flows.get("parent_net_profit")
        if parent_np is not None and q_np is not None and q_np > ZERO:
            extra["profit_qoq"] = str(_q6((parent_np / q_np) - ONE))

    cash_to_short_dec = parse_financial_amount(extra.get("cash_to_short_debt"))
    health_score, health_grade, health_dims, risk_flags = evaluate_health_and_flags(
        report_template=tmpl,
        revenue=revenue,
        parent_net_profit=parent_np,
        deducted_net_profit=deducted_np,
        operating_cash_flow=ocf,
        roe=roe,
        gross_margin=gross_margin,
        net_margin=net_margin,
        revenue_yoy=rev_yoy,
        profit_yoy=profit_yoy,
        ocf_to_net_profit=ocf_to_net_profit,
        debt_to_asset=debt_to_asset,
        goodwill_to_equity=goodwill_to_equity,
        current_ratio=current_ratio,
        cash_and_equivalents=cash_val,
        total_assets=total_assets,
        interest_bearing_debt=ib_debt,
        cash_to_short_debt=cash_to_short_dec,
        receivable_yoy=recv_yoy,
        inventory_yoy=inv_yoy,
        extra_metrics=extra,
    )
    extra["health_dimensions"] = health_dims

    return FinancialMetric(
        asset_id=stmt.asset_id,
        period_scope=snap.period_scope,
        report_date=stmt.report_date,
        announce_date=snap.announce_date,
        report_template=tmpl,
        formula_version=FORMULA_VERSION,
        revenue=_q4(revenue) if revenue is not None else None,
        parent_net_profit=_q4(parent_np) if parent_np is not None else None,
        deducted_net_profit=_q4(deducted_np) if deducted_np is not None else None,
        operating_cash_flow=_q4(ocf) if ocf is not None else None,
        free_cash_flow=_q4(fcf) if fcf is not None else None,
        revenue_yoy=rev_yoy,
        parent_net_profit_yoy=profit_yoy,
        gross_margin=gross_margin,
        net_margin=net_margin,
        roe=roe,
        roic=roic,
        asset_turnover=asset_turnover,
        equity_multiplier=equity_multiplier,
        debt_to_asset=debt_to_asset,
        ocf_to_net_profit=ocf_to_net_profit,
        goodwill_to_equity=goodwill_to_equity,
        current_ratio=current_ratio,
        health_score=health_score,
        health_grade=health_grade,
        risk_flags=risk_flags,
        extra_metrics=extra,
    )


def compute_financial_metrics_for_asset(
    statements: Sequence[FinancialStatement],
) -> list[FinancialMetric]:
    """为单只标的批量重算全历史 4 种口径（FY / SINGLE_Q / TTM / CUMULATIVE）衍生指标。"""
    if not statements:
        return []
    scopes = build_scope_snapshots(statements)
    all_metrics: list[FinancialMetric] = []

    for scope_name in ("FY", "SINGLE_Q", "TTM", "CUMULATIVE"):
        snaps = scopes[scope_name]
        by_year_type = {
            (sp.statement.report_date.year, sp.statement.report_type): sp for sp in snaps
        }
        by_seq = {_quarter_seq(sp.statement): sp for sp in snaps}

        for sp in snaps:
            rdate = sp.statement.report_date
            rtype = sp.statement.report_type
            prev_yoy = by_year_type.get((rdate.year - 1, rtype))
            prev_3y = by_year_type.get((rdate.year - 3, rtype))
            seq = _quarter_seq(sp.statement)
            prev_qoq = by_seq.get(seq - 1) if scope_name == "SINGLE_Q" else None
            begin_snap = _find_balance_begin_snapshot(sp, by_year_type, by_seq.get(seq - 1))

            metric = _compute_single_metric_row(
                snap=sp,
                prev_yoy=prev_yoy,
                prev_3y=prev_3y,
                prev_qoq=prev_qoq,
                begin_stock_snap=begin_snap,
            )
            all_metrics.append(metric)

    return all_metrics
