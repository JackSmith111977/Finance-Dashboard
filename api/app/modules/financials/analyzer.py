"""30 秒财务体检评分、排雷红绿灯、利润桑基图与资产负债双环结构构造器。"""

from __future__ import annotations

from collections.abc import Mapping
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.modules.financials.canonical import parse_financial_amount

ZERO = Decimal("0")
ONE = Decimal("1")
FOUR_DP = Decimal("0.0001")
SIX_DP = Decimal("0.000001")


def _q4(val: Decimal) -> Decimal:
    return val.quantize(FOUR_DP, rounding=ROUND_HALF_UP)


def _q6(val: Decimal) -> Decimal:
    return val.quantize(SIX_DP, rounding=ROUND_HALF_UP)


def _clamp_score(val: Decimal) -> int:
    clamped = max(ZERO, min(Decimal("100"), val))
    return int(clamped.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _dec(val: Any) -> Decimal | None:
    return parse_financial_amount(val)


def evaluate_health_and_flags(
    *,
    report_template: str,
    revenue: Decimal | None,
    parent_net_profit: Decimal | None,
    deducted_net_profit: Decimal | None,
    operating_cash_flow: Decimal | None,
    roe: Decimal | None,
    gross_margin: Decimal | None,
    net_margin: Decimal | None,
    revenue_yoy: Decimal | None,
    profit_yoy: Decimal | None,
    ocf_to_net_profit: Decimal | None,
    debt_to_asset: Decimal | None,
    goodwill_to_equity: Decimal | None,
    current_ratio: Decimal | None,
    cash_and_equivalents: Decimal | None,
    total_assets: Decimal | None,
    interest_bearing_debt: Decimal | None,
    cash_to_short_debt: Decimal | None,
    receivable_yoy: Decimal | None,
    inventory_yoy: Decimal | None,
    extra_metrics: Mapping[str, Any],
) -> tuple[int, str, dict[str, int], list[dict[str, Any]]]:
    """计算 30 秒财务体检总分、五维雷达分项、等级与 6 项排雷红绿灯。

    1. 公式与口径：五维独立归一化至 0..100，按行业模板加权得总分；
    2. 边界处理：缺失子项取中性分 60（不因单科目未披露拉爆评分）；
    3. 适用模板：GENERAL 全量 6 项；BANK/SECURITIES/INSURANCE 自动屏蔽不适用指标。
    """
    is_financial = report_template in {"BANK", "SECURITIES", "INSURANCE"}

    # 1) 盈利能力维度（profitability）
    prof_score = Decimal("55")
    if roe is not None:
        if roe >= Decimal("0.20"):
            prof_score = Decimal("92")
        elif roe >= Decimal("0.12"):
            prof_score = Decimal("80")
        elif roe >= Decimal("0.06"):
            prof_score = Decimal("64")
        elif roe > ZERO:
            prof_score = Decimal("45")
        else:
            prof_score = Decimal("20")
    if not is_financial and gross_margin is not None and gross_margin >= Decimal("0.40"):
        prof_score += Decimal("6")
    elif is_financial:
        cti = _dec(extra_metrics.get("cost_to_income_ratio"))
        if cti is not None and cti <= Decimal("0.35"):
            prof_score += Decimal("6")
    elif net_margin is not None and net_margin >= Decimal("0.15"):
        prof_score += Decimal("4")

    # 2) 成长动能维度（growth）
    growth_parts: list[Decimal] = []
    for yoy in (revenue_yoy, profit_yoy):
        if yoy is None:
            continue
        if yoy >= Decimal("0.25"):
            growth_parts.append(Decimal("92"))
        elif yoy >= Decimal("0.10"):
            growth_parts.append(Decimal("78"))
        elif yoy >= ZERO:
            growth_parts.append(Decimal("62"))
        elif yoy >= Decimal("-0.15"):
            growth_parts.append(Decimal("42"))
        else:
            growth_parts.append(Decimal("22"))
    growth_score = (
        sum(growth_parts, ZERO) / Decimal(len(growth_parts)) if growth_parts else Decimal("60")
    )

    # 3) 现金流维度（cash_flow）
    cash_score = Decimal("60")
    if ocf_to_net_profit is not None:
        if ocf_to_net_profit >= Decimal("1.00"):
            cash_score = Decimal("92")
        elif ocf_to_net_profit >= Decimal("0.80"):
            cash_score = Decimal("80")
        elif ocf_to_net_profit >= Decimal("0.50"):
            cash_score = Decimal("58")
        else:
            cash_score = Decimal("30")
    elif (
        parent_net_profit is not None
        and parent_net_profit > ZERO
        and operating_cash_flow is not None
    ):
        if operating_cash_flow < ZERO:
            cash_score = Decimal("25")

    # 4) 偿债安全维度（solvency）
    solv_score = Decimal("65")
    if is_financial:
        ldr = _dec(extra_metrics.get("loan_to_deposit_ratio"))
        if ldr is not None:
            solv_score = Decimal("85") if ldr <= Decimal("0.85") else Decimal("62")
    else:
        if cash_to_short_debt is not None:
            if cash_to_short_debt >= Decimal("1.50"):
                solv_score = Decimal("92")
            elif cash_to_short_debt >= Decimal("1.00"):
                solv_score = Decimal("78")
            elif cash_to_short_debt >= Decimal("0.60"):
                solv_score = Decimal("52")
            else:
                solv_score = Decimal("28")
        elif debt_to_asset is not None:
            if debt_to_asset <= Decimal("0.40"):
                solv_score = Decimal("88")
            elif debt_to_asset <= Decimal("0.60"):
                solv_score = Decimal("72")
            elif debt_to_asset <= Decimal("0.75"):
                solv_score = Decimal("50")
            else:
                solv_score = Decimal("28")
        if current_ratio is not None and current_ratio < ONE:
            solv_score -= Decimal("10")

    # 5) 资产与盈利质量维度（quality）
    qual_score = Decimal("82")
    if goodwill_to_equity is not None:
        if goodwill_to_equity >= Decimal("0.25"):
            qual_score -= Decimal("30")
        elif goodwill_to_equity >= Decimal("0.10"):
            qual_score -= Decimal("12")
    if (
        parent_net_profit is not None
        and parent_net_profit > ZERO
        and deducted_net_profit is not None
    ):
        ratio = deducted_net_profit / parent_net_profit
        if ratio < Decimal("0.50"):
            qual_score -= Decimal("25")
        elif ratio < Decimal("0.75"):
            qual_score -= Decimal("10")

    dims = {
        "profitability": _clamp_score(prof_score),
        "growth": _clamp_score(growth_score),
        "cash_flow": _clamp_score(cash_score),
        "solvency": _clamp_score(solv_score),
        "quality": _clamp_score(qual_score),
    }

    if is_financial:
        total = (
            Decimal(dims["profitability"]) * Decimal("0.35")
            + Decimal(dims["growth"]) * Decimal("0.25")
            + Decimal(dims["cash_flow"]) * Decimal("0.15")
            + Decimal(dims["solvency"]) * Decimal("0.15")
            + Decimal(dims["quality"]) * Decimal("0.10")
        )
    else:
        total = (
            Decimal(dims["profitability"]) * Decimal("0.25")
            + Decimal(dims["growth"]) * Decimal("0.20")
            + Decimal(dims["cash_flow"]) * Decimal("0.25")
            + Decimal(dims["solvency"]) * Decimal("0.20")
            + Decimal(dims["quality"]) * Decimal("0.10")
        )

    health_score = _clamp_score(total)
    if health_score >= 80:
        grade = "STRONG"
    elif health_score >= 60:
        grade = "NEUTRAL"
    elif health_score >= 40:
        grade = "CAUTION"
    else:
        grade = "RISK"

    flags = _build_risk_flags(
        is_financial=is_financial,
        revenue=revenue,
        parent_net_profit=parent_net_profit,
        deducted_net_profit=deducted_net_profit,
        operating_cash_flow=operating_cash_flow,
        ocf_to_net_profit=ocf_to_net_profit,
        goodwill_to_equity=goodwill_to_equity,
        cash_and_equivalents=cash_and_equivalents,
        total_assets=total_assets,
        interest_bearing_debt=interest_bearing_debt,
        cash_to_short_debt=cash_to_short_debt,
        revenue_yoy=revenue_yoy,
        receivable_yoy=receivable_yoy,
        inventory_yoy=inventory_yoy,
    )
    return health_score, grade, dims, flags


def _build_risk_flags(
    *,
    is_financial: bool,
    revenue: Decimal | None,
    parent_net_profit: Decimal | None,
    deducted_net_profit: Decimal | None,
    operating_cash_flow: Decimal | None,
    ocf_to_net_profit: Decimal | None,
    goodwill_to_equity: Decimal | None,
    cash_and_equivalents: Decimal | None,
    total_assets: Decimal | None,
    interest_bearing_debt: Decimal | None,
    cash_to_short_debt: Decimal | None,
    revenue_yoy: Decimal | None,
    receivable_yoy: Decimal | None,
    inventory_yoy: Decimal | None,
) -> list[dict[str, Any]]:
    flags: list[dict[str, Any]] = []

    # 1. 净现比 / 盈利含金量
    if (
        parent_net_profit is not None
        and parent_net_profit > ZERO
        and operating_cash_flow is not None
        and operating_cash_flow < ZERO
    ):
        flags.append(
            {
                "code": "CASH_CONVERSION",
                "level": "DANGER",
                "title": "盈利含金量（净现比）",
                "value": str(_q4(ocf_to_net_profit))
                if ocf_to_net_profit is not None
                else "负现金流",
                "threshold": ">= 0.80",
                "detail": "净利润为正但经营现金流净额为负，盈利未能转化为真实现金。",
            }
        )
    elif ocf_to_net_profit is not None:
        if ocf_to_net_profit >= Decimal("0.80"):
            lvl, msg = "PASS", "经营现金流充分覆盖净利润，盈利兑现能力稳健。"
        elif ocf_to_net_profit >= Decimal("0.50"):
            lvl, msg = "WARN", "净现比处于 0.50~0.80 区间，建议关注回款节奏。"
        else:
            lvl, msg = "DANGER", "净现比低于 0.50，账面利润现金转化偏弱。"
        flags.append(
            {
                "code": "CASH_CONVERSION",
                "level": lvl,
                "title": "盈利含金量（净现比）",
                "value": str(_q4(ocf_to_net_profit)),
                "threshold": ">= 0.80",
                "detail": msg,
            }
        )

    # 2. 商誉占净资产
    gw = goodwill_to_equity if goodwill_to_equity is not None else ZERO
    if gw >= Decimal("0.25"):
        gw_lvl, gw_msg = "DANGER", "商誉占净资产 >= 25%，并购资产面临较大减值冲击风险。"
    elif gw >= Decimal("0.10"):
        gw_lvl, gw_msg = "WARN", "商誉占净资产在 10%~25%，需持续跟踪被并购标的表现。"
    else:
        gw_lvl, gw_msg = "PASS", "商誉占净资产比例较低，减值隐患可控。"
    flags.append(
        {
            "code": "GOODWILL_OVERHANG",
            "level": gw_lvl,
            "title": "商誉减值风险",
            "value": str(_q4(gw)),
            "threshold": "< 0.10",
            "detail": gw_msg,
        }
    )

    # 3~5 仅适用于一般工商企业
    if not is_financial:
        if (
            cash_and_equivalents is not None
            and interest_bearing_debt is not None
            and total_assets is not None
            and total_assets > ZERO
        ):
            cash_r = cash_and_equivalents / total_assets
            debt_r = interest_bearing_debt / total_assets
            if cash_r >= Decimal("0.20") and debt_r >= Decimal("0.35"):
                hc_lvl = "DANGER"
                hc_msg = "账面货币资金与有息负债同时显著偏高，需警惕受限资金或存贷双高异常。"
            elif cash_r >= Decimal("0.15") and debt_r >= Decimal("0.25"):
                hc_lvl = "WARN"
                hc_msg = "账面现金较充裕同时存在一定规模有息负债，建议核对利息收入匹配度。"
            else:
                hc_lvl = "PASS"
                hc_msg = "资金与有息负债配比健康，未见典型存贷双高特征。"
            flags.append(
                {
                    "code": "HIGH_CASH_HIGH_DEBT",
                    "level": hc_lvl,
                    "title": "存贷双高预警",
                    "value": f"现金 {_q4(cash_r)} / 有息债 {_q4(debt_r)}",
                    "threshold": "避免 现金>=15% 且 有息债>=25%",
                    "detail": hc_msg,
                }
            )

        if cash_to_short_debt is not None:
            if cash_to_short_debt >= Decimal("1.20"):
                d_lvl, d_msg = "PASS", "在手货币资金可充分覆盖短期有息债务。"
            elif cash_to_short_debt >= Decimal("0.80"):
                d_lvl, d_msg = "WARN", "现金短债比接近临界线，短期偿债缓冲一般。"
            else:
                d_lvl, d_msg = "DANGER", "现金短债比低于 0.80，存在短期流动性承压隐患。"
            flags.append(
                {
                    "code": "DEBT_PRESSURE",
                    "level": d_lvl,
                    "title": "短债偿付压力",
                    "value": f"{_q4(cash_to_short_debt)}x",
                    "threshold": ">= 1.20x",
                    "detail": d_msg,
                }
            )
        else:
            flags.append(
                {
                    "code": "DEBT_PRESSURE",
                    "level": "PASS",
                    "title": "短债偿付压力",
                    "value": "无有息短债",
                    "threshold": ">= 1.20x",
                    "detail": "当期无短期有息借款压力。",
                }
            )

        if revenue_yoy is not None and (receivable_yoy is not None or inventory_yoy is not None):
            gaps = [val - revenue_yoy for val in (receivable_yoy, inventory_yoy) if val is not None]
            max_gap = max(gaps) if gaps else ZERO
            if max_gap >= Decimal("0.30"):
                b_lvl, b_msg = "DANGER", "应收或存货增速大幅跑赢营收 >= 30%，存在赊销压货迹象。"
            elif max_gap >= Decimal("0.15"):
                b_lvl, b_msg = "WARN", "应收或存货增速略高于营收 15%~30%，需跟踪周转效率。"
            else:
                b_lvl, b_msg = "PASS", "应收账款与存货扩张节奏与营收匹配良好。"
            flags.append(
                {
                    "code": "RECEIVABLE_INVENTORY_BLOAT",
                    "level": b_lvl,
                    "title": "应收/存货膨胀",
                    "value": str(_q4(max_gap)),
                    "threshold": "< 营收同比 + 0.15",
                    "detail": b_msg,
                }
            )

    # 6. 扣非与归母利润背离
    if parent_net_profit is not None and deducted_net_profit is not None:
        if parent_net_profit > ZERO and deducted_net_profit <= ZERO:
            dp_lvl, dp_val, dp_msg = (
                "DANGER",
                "主业亏损",
                "归母净利润盈利但扣非后主业亏损，利润高度依赖非经常性损益。",
            )
        elif parent_net_profit > ZERO:
            ratio = deducted_net_profit / parent_net_profit
            dp_val = str(_q4(ratio))
            if ratio >= Decimal("0.75"):
                dp_lvl, dp_msg = "PASS", "主业扣非利润占比高，盈利可持续性强。"
            elif ratio >= Decimal("0.50"):
                dp_lvl, dp_msg = "WARN", "非经常性损益贡献占比偏高，主业纯度一般。"
            else:
                dp_lvl, dp_msg = "DANGER", "扣非归母占比不足 50%，主业核心盈利偏弱。"
        else:
            dp_lvl, dp_val, dp_msg = (
                "WARN",
                "净利润为负",
                "当期归母净利润亏损，无法按常规占比评估。",
            )
        flags.append(
            {
                "code": "DEDUCTED_PROFIT_DIVERGENCE",
                "level": dp_lvl,
                "title": "扣非与归母背离",
                "value": dp_val,
                "threshold": ">= 0.75",
                "detail": dp_msg,
            }
        )

    level_rank = {"DANGER": 0, "WARN": 1, "PASS": 2}
    flags.sort(key=lambda item: level_rank.get(str(item.get("level")), 9))
    return flags


def build_sankey_data(
    *,
    report_template: str,
    revenue: Decimal | None,
    is_items: Mapping[str, Any],
) -> dict[str, Any] | None:
    """构造利润流向桑基图节点与边（严格保证流向金额为正，支持一般工商与金融模板）。"""
    rev = revenue if revenue is not None else _dec(is_items.get("total_operating_revenue"))
    if rev is None or rev <= ZERO:
        return None

    nodes: list[dict[str, str]] = []
    links: list[dict[str, Any]] = []
    seen_nodes: set[str] = set()

    def _add_node(name: str, category: str) -> None:
        if name not in seen_nodes:
            seen_nodes.add(name)
            nodes.append({"name": name, "category": category})

    def _add_link(source: str, target: str, val: Decimal | None) -> None:
        if val is not None and val > ZERO:
            links.append({"source": source, "target": target, "value": str(_q4(val))})

    is_financial = report_template in {"BANK", "SECURITIES", "INSURANCE"}
    op_tax = _dec(is_items.get("operating_tax")) or ZERO
    tax_exp = _dec(is_items.get("income_tax")) or ZERO
    parent_np = _dec(is_items.get("parent_net_profit"))
    minority_np = _dec(is_items.get("minority_interest_profit")) or ZERO
    net_np = _dec(is_items.get("net_profit"))

    if is_financial:
        _add_node("营业总收入", "revenue")
        net_int = _dec(is_items.get("net_interest_income")) or ZERO
        net_fee = _dec(is_items.get("net_fee_income")) or ZERO
        other_rev = max(ZERO, rev - max(ZERO, net_int) - max(ZERO, net_fee))
        if net_int > ZERO:
            _add_node("利息净收入", "income_source")
            _add_link("利息净收入", "营业总收入", net_int)
        if net_fee > ZERO:
            _add_node("手续费及佣金净收入", "income_source")
            _add_link("手续费及佣金净收入", "营业总收入", net_fee)
        if other_rev > ZERO:
            _add_node("其他非息收入", "income_source")
            _add_link("其他非息收入", "营业总收入", other_rev)

        bm_exp = _dec(is_items.get("business_and_manage_expense")) or ZERO
        imp_loss = abs(_dec(is_items.get("credit_impairment_loss")) or ZERO)
        for label, val, cat in (
            ("业务及管理费", bm_exp, "expense"),
            ("信用减值损失", imp_loss, "expense"),
            ("税金及附加", op_tax, "tax"),
            ("所得税费用", tax_exp, "tax"),
        ):
            if val > ZERO:
                _add_node(label, cat)
                _add_link("营业总收入", label, val)

        if parent_np is not None and parent_np > ZERO:
            _add_node("归母净利润", "profit")
            _add_link("营业总收入", "归母净利润", parent_np)
        if minority_np > ZERO:
            _add_node("少数股东损益", "profit")
            _add_link("营业总收入", "少数股东损益", minority_np)
        elif net_np is not None and net_np > ZERO and parent_np is None:
            _add_node("净利润", "profit")
            _add_link("营业总收入", "净利润", net_np)
        used = {link["source"] for link in links} | {link["target"] for link in links}
        filtered_nodes = [n for n in nodes if n["name"] in used]
        return {"nodes": filtered_nodes, "links": links} if links else None

    op_cost = _dec(is_items.get("operating_cost")) or ZERO
    sell_exp = _dec(is_items.get("selling_expense")) or ZERO
    admin_exp = _dec(is_items.get("admin_expense")) or ZERO
    rd_exp = _dec(is_items.get("rd_expense")) or ZERO
    fin_exp = _dec(is_items.get("finance_expense")) or ZERO
    inv_inc = _dec(is_items.get("investment_income")) or ZERO
    gross_profit = max(ZERO, rev - op_cost)

    _add_node("营业总收入", "revenue")
    if op_cost > ZERO:
        _add_node("营业成本", "cost")
        _add_link("营业总收入", "营业成本", op_cost)
    if gross_profit > ZERO:
        _add_node("毛利池", "pool")
        _add_link("营业总收入", "毛利池", gross_profit)

    pool_source = "毛利池" if gross_profit > ZERO else "营业总收入"
    if inv_inc > ZERO:
        _add_node("投资收益", "income_source")
        _add_link("投资收益", pool_source, inv_inc)
    if fin_exp < ZERO:
        _add_node("利息净收益", "income_source")
        _add_link("利息净收益", pool_source, abs(fin_exp))

    for label, val, cat in (
        ("税金及附加", op_tax, "tax"),
        ("销售费用", sell_exp, "expense"),
        ("管理费用", admin_exp, "expense"),
        ("研发费用", rd_exp, "expense"),
        ("财务费用", fin_exp if fin_exp > ZERO else ZERO, "expense"),
        ("所得税费用", tax_exp, "tax"),
    ):
        if val > ZERO:
            _add_node(label, cat)
            _add_link(pool_source, label, val)

    if parent_np is not None and parent_np > ZERO:
        _add_node("归母净利润", "profit")
        _add_link(pool_source, "归母净利润", parent_np)
    if minority_np > ZERO:
        _add_node("少数股东损益", "profit")
        _add_link(pool_source, "少数股东损益", minority_np)
    elif net_np is not None and net_np > ZERO and parent_np is None:
        _add_node("净利润", "profit")
        _add_link(pool_source, "净利润", net_np)

    if not links:
        return None
    used = {link["source"] for link in links} | {link["target"] for link in links}
    filtered_nodes = [n for n in nodes if n["name"] in used]
    return {"nodes": filtered_nodes, "links": links}


def _join_composition(parts: list[tuple[str, Decimal]]) -> str:
    labels = [name for name, amt in parts if amt > ZERO]
    return f"表内：{' + '.join(labels)}" if labels else ""


def build_balance_structure(
    *,
    report_template: str,
    total_assets: Decimal | None,
    total_liabilities: Decimal | None,
    parent_equity: Decimal | None,
    bs_items: Mapping[str, Any],
) -> dict[str, Any] | None:
    """构造资产负债双环图切片与偿债安全垫对照数据（全量对齐表内科目并附组成说明）。"""
    if total_assets is None or total_assets <= ZERO:
        return None

    liabilities = total_liabilities if total_liabilities is not None else ZERO
    t_equity = _dec(bs_items.get("total_equity"))
    if t_equity is None:
        t_equity = max(ZERO, total_assets - liabilities)
    raw_minority = _dec(bs_items.get("minority_equity"))
    p_equity = parent_equity if parent_equity is not None else _dec(bs_items.get("parent_equity"))
    if p_equity is None:
        p_equity = max(ZERO, t_equity - raw_minority) if raw_minority is not None else t_equity
    minority_eq = raw_minority if raw_minority is not None else max(ZERO, t_equity - p_equity)
    total_side = liabilities + t_equity
    side_denom = total_side if total_side > ZERO else total_assets

    is_bank = report_template == "BANK"
    cash_val = (
        (_dec(bs_items.get("cash_and_pbc_deposits")) or ZERO)
        if is_bank
        else (_dec(bs_items.get("cash_and_equivalents")) or ZERO)
    )
    st_debt = _dec(bs_items.get("short_term_debt"))
    ib_debt = _dec(bs_items.get("interest_bearing_debt"))
    fin_inv = _dec(bs_items.get("financial_investments")) or ZERO
    fixed_val = _dec(bs_items.get("fixed_assets")) or ZERO
    cip_val = _dec(bs_items.get("cip")) or ZERO
    fixed_cip = fixed_val + cip_val
    gw_val = _dec(bs_items.get("goodwill")) or ZERO
    intang_val = _dec(bs_items.get("intangible_assets")) or ZERO
    gw_intang = gw_val + intang_val
    lt_eq_inv = _dec(bs_items.get("long_term_equity_investment")) or ZERO

    def _slice_item(
        key: str,
        label: str,
        val: Decimal,
        denom: Decimal,
        category: str | None = None,
        composition: str | None = None,
    ) -> dict[str, Any]:
        clamped = max(ZERO, val)
        item: dict[str, Any] = {
            "key": key,
            "label": label,
            "value": str(_q4(clamped)),
            "ratio": str(_q6(clamped / denom)) if denom > ZERO else "0.000000",
        }
        if category is not None:
            item["category"] = category
        if composition:
            item["composition"] = composition
        return item

    if is_bank:
        loans = _dec(bs_items.get("loans_and_advances")) or ZERO
        ib_dep = _dec(bs_items.get("interbank_deposits")) or ZERO
        pbc_and_ib = cash_val + ib_dep
        other_a = max(
            ZERO,
            total_assets - loans - fin_inv - pbc_and_ib - fixed_cip - lt_eq_inv - gw_intang,
        )
        assets_slices = [
            _slice_item(
                "loans_and_advances",
                "发放贷款及垫款",
                loans,
                total_assets,
                composition="表内：发放贷款及垫款",
            ),
            _slice_item(
                "financial_investments",
                "金融资产投资",
                fin_inv,
                total_assets,
                composition="表内：金融资产投资",
            ),
            _slice_item(
                "cash_and_pbc",
                "现金及存放央行/同业",
                pbc_and_ib,
                total_assets,
                composition=_join_composition(
                    [("现金及存放中央银行款项", cash_val), ("存放同业款项", ib_dep)]
                ),
            ),
            _slice_item(
                "fixed_and_cip",
                "固定资产与在建",
                fixed_cip,
                total_assets,
                composition=_join_composition([("固定资产", fixed_val), ("在建工程", cip_val)]),
            ),
            _slice_item(
                "long_term_equity_investment",
                "长期股权投资",
                lt_eq_inv,
                total_assets,
                composition="表内：长期股权投资",
            ),
            _slice_item(
                "goodwill_and_intangible",
                "商誉与无形资产",
                gw_intang,
                total_assets,
                composition=_join_composition([("商誉", gw_val), ("无形资产", intang_val)]),
            ),
            _slice_item(
                "other_assets",
                "其他未列示资产",
                other_a,
                total_assets,
                composition="表内：资产总计 − 上述已列示资产明细",
            ),
        ]
        deposits = _dec(bs_items.get("customer_deposits")) or ZERO
        ib_liab = _dec(bs_items.get("interbank_liabilities")) or ZERO
        bonds_p = _dec(bs_items.get("bonds_payable")) or ZERO
        ib_and_bonds = ib_liab + bonds_p
        other_l = max(ZERO, liabilities - deposits - ib_and_bonds)
        liab_eq_slices = [
            _slice_item(
                "customer_deposits",
                "吸收存款",
                deposits,
                side_denom,
                "non_interest",
                "表内：吸收存款",
            ),
            _slice_item(
                "interbank_bonds",
                "同业及发行债券",
                ib_and_bonds,
                side_denom,
                "interest",
                _join_composition([("同业存放与拆入", ib_liab), ("应付债券", bonds_p)]),
            ),
            _slice_item(
                "other_liabilities",
                "其他负债",
                other_l,
                side_denom,
                "non_interest",
                "表内：负债合计 − 吸收存款 − 同业及发行债券",
            ),
            _slice_item(
                "parent_equity",
                "归母股东权益",
                p_equity,
                side_denom,
                "equity",
                "表内：归属于母公司股东权益",
            ),
            _slice_item(
                "minority_equity",
                "少数股东权益",
                minority_eq,
                side_denom,
                "equity",
                "表内：少数股东权益",
            ),
        ]
    else:
        recv_acc = _dec(bs_items.get("accounts_receivable")) or ZERO
        recv_notes = _dec(bs_items.get("notes_receivable")) or ZERO
        recv_total = recv_acc + recv_notes
        if recv_acc > ZERO and recv_notes > ZERO:
            recv_label = "应收账款及票据"
        elif recv_notes > ZERO and recv_acc <= ZERO:
            recv_label = "应收票据及融资"
        else:
            recv_label = "应收账款"
        prepay = _dec(bs_items.get("prepayments")) or ZERO
        inv = _dec(bs_items.get("inventory")) or ZERO
        listed_sum = (
            cash_val + fin_inv + recv_total + prepay + inv + fixed_cip + gw_intang + lt_eq_inv
        )
        other_a = max(ZERO, total_assets - listed_sum)
        assets_slices = [
            _slice_item(
                "cash_and_equivalents",
                "货币资金",
                cash_val,
                total_assets,
                composition="表内：货币资金",
            ),
            _slice_item(
                "financial_investments",
                "金融资产投资",
                fin_inv,
                total_assets,
                composition="表内：金融资产投资",
            ),
            _slice_item(
                "accounts_receivable",
                recv_label,
                recv_total,
                total_assets,
                composition=_join_composition(
                    [("应收账款", recv_acc), ("应收票据及融资", recv_notes)]
                ),
            ),
            _slice_item(
                "prepayments",
                "预付款项",
                prepay,
                total_assets,
                composition="表内：预付款项",
            ),
            _slice_item(
                "inventory",
                "存货",
                inv,
                total_assets,
                composition="表内：存货",
            ),
            _slice_item(
                "fixed_and_cip",
                "固定资产与在建",
                fixed_cip,
                total_assets,
                composition=_join_composition([("固定资产", fixed_val), ("在建工程", cip_val)]),
            ),
            _slice_item(
                "goodwill_and_intangible",
                "商誉与无形资产",
                gw_intang,
                total_assets,
                composition=_join_composition([("商誉", gw_val), ("无形资产", intang_val)]),
            ),
            _slice_item(
                "long_term_equity_investment",
                "长期股权投资",
                lt_eq_inv,
                total_assets,
                composition="表内：长期股权投资",
            ),
            _slice_item(
                "other_assets",
                "其他未列示资产",
                other_a,
                total_assets,
                composition="表内：资产总计 − 上述已列示资产明细",
            ),
        ]

        st = st_debt if st_debt is not None else ZERO
        ib = ib_debt if ib_debt is not None else st
        lt = max(ZERO, ib - st)
        non_interest = max(ZERO, liabilities - ib)
        st_comp = (
            _join_composition(
                [
                    ("短期借款", _dec(bs_items.get("short_term_loans")) or ZERO),
                    (
                        "一年内到期的非流动负债",
                        _dec(bs_items.get("non_current_liab_due_1y")) or ZERO,
                    ),
                ]
            )
            or "表内：短期有息负债（派生）"
        )
        lt_comp = (
            _join_composition(
                [
                    ("长期借款", _dec(bs_items.get("long_term_loans")) or ZERO),
                    ("应付债券", _dec(bs_items.get("bonds_payable")) or ZERO),
                    ("租赁负债", _dec(bs_items.get("lease_liabilities")) or ZERO),
                ]
            )
            or "表内：长期有息负债（派生）"
        )
        liab_eq_slices = [
            _slice_item(
                "parent_equity",
                "归母股东权益",
                p_equity,
                side_denom,
                "equity",
                "表内：归属于母公司股东权益",
            ),
            _slice_item(
                "minority_equity",
                "少数股东权益",
                minority_eq,
                side_denom,
                "equity",
                "表内：少数股东权益",
            ),
            _slice_item(
                "non_interest_liabilities",
                "经营性无息负债",
                non_interest,
                side_denom,
                "non_interest",
                "表内：负债合计 − 总有息负债",
            ),
            _slice_item(
                "long_term_debt",
                "长期有息负债",
                lt,
                side_denom,
                "interest",
                lt_comp,
            ),
            _slice_item(
                "short_term_debt",
                "短期有息负债",
                st,
                side_denom,
                "interest",
                st_comp,
            ),
        ]

    assets_slices = [s for s in assets_slices if Decimal(s["value"]) > ZERO]
    liab_eq_slices = [s for s in liab_eq_slices if Decimal(s["value"]) > ZERO]

    debt_to_asset = _q6(liabilities / total_assets)
    ib_ratio = _q6(ib_debt / total_assets) if ib_debt is not None else None
    cash_to_st = _q6(cash_val / st_debt) if st_debt is not None and st_debt > ZERO else None

    return {
        "total_assets": str(_q4(total_assets)),
        "debt_to_asset": str(debt_to_asset),
        "interest_bearing_debt_ratio": str(ib_ratio) if ib_ratio is not None else None,
        "cash_and_equivalents": str(_q4(cash_val)),
        "short_term_debt": str(_q4(st_debt)) if st_debt is not None else None,
        "interest_bearing_debt": str(_q4(ib_debt)) if ib_debt is not None else None,
        "cash_to_short_debt": str(cash_to_st) if cash_to_st is not None else None,
        "assets_slices": assets_slices,
        "liabilities_equity_slices": liab_eq_slices,
    }
