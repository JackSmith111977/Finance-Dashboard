import type {
  BalanceStructureDataDTO,
  FinancialMetricPointDTO,
  FinancialMetricsResponse,
  FinancialStatementsResponse,
  FinancialSummaryResponse,
  SankeyDiagramDataDTO,
} from "@/lib/api/client";

const DEMO_FRESHNESS = {
  source_mode: "EOD" as const,
  as_of: "2026-09-30",
  is_stale: false,
  sync_status: "READY" as const,
};

function buildGeneralBalance(
  scale: number,
  cashRatio: number,
  stRatio: number,
): BalanceStructureDataDTO {
  const total = scale * 1e8;
  const cash = total * cashRatio;
  const recv = total * 0.012;
  const inv = total * 0.175;
  const fixed = total * 0.082;
  const gw = total * 0.025;
  const otherA = Math.max(0, total - cash - recv - inv - fixed - gw);

  const pEq = total * 0.785;
  const mEq = total * 0.031;
  const st = total * stRatio;
  const lt = total * 0.008;
  const nonInt = Math.max(0, total - pEq - mEq - st - lt);
  const totalLiab = st + lt + nonInt;

  return {
    total_assets: total.toFixed(4),
    debt_to_asset: (totalLiab / total).toFixed(6),
    interest_bearing_debt_ratio: ((st + lt) / total).toFixed(6),
    cash_and_equivalents: cash.toFixed(4),
    short_term_debt: st.toFixed(4),
    interest_bearing_debt: (st + lt).toFixed(4),
    cash_to_short_debt: st > 0 ? (cash / st).toFixed(6) : null,
    assets_slices: [
      {
        key: "cash_and_equivalents",
        label: "货币资金",
        value: cash.toFixed(4),
        ratio: (cash / total).toFixed(6),
      },
      { key: "inventory", label: "存货", value: inv.toFixed(4), ratio: (inv / total).toFixed(6) },
      {
        key: "fixed_and_cip",
        label: "固定资产与在建",
        value: fixed.toFixed(4),
        ratio: (fixed / total).toFixed(6),
      },
      {
        key: "goodwill_and_intangible",
        label: "商誉与无形资产",
        value: gw.toFixed(4),
        ratio: (gw / total).toFixed(6),
      },
      {
        key: "accounts_receivable",
        label: "应收账款",
        value: recv.toFixed(4),
        ratio: (recv / total).toFixed(6),
      },
      {
        key: "other_assets",
        label: "其他资产",
        value: otherA.toFixed(4),
        ratio: (otherA / total).toFixed(6),
      },
    ],
    liabilities_equity_slices: [
      {
        key: "parent_equity",
        label: "归母股东权益",
        value: pEq.toFixed(4),
        ratio: (pEq / total).toFixed(6),
        category: "equity",
      },
      {
        key: "minority_equity",
        label: "少数股东权益",
        value: mEq.toFixed(4),
        ratio: (mEq / total).toFixed(6),
        category: "equity",
      },
      {
        key: "non_interest_liabilities",
        label: "经营性无息负债",
        value: nonInt.toFixed(4),
        ratio: (nonInt / total).toFixed(6),
        category: "non_interest",
      },
      {
        key: "long_term_debt",
        label: "长期有息负债",
        value: lt.toFixed(4),
        ratio: (lt / total).toFixed(6),
        category: "interest",
      },
      {
        key: "short_term_debt",
        label: "短期有息负债",
        value: st.toFixed(4),
        ratio: (st / total).toFixed(6),
        category: "interest",
      },
    ],
  };
}

function buildGeneralSankey(revYi: number): SankeyDiagramDataDTO {
  const rev = revYi * 1e8;
  const cost = rev * 0.082;
  const gross = rev - cost;
  const tax = rev * 0.148;
  const sell = rev * 0.033;
  const admin = rev * 0.049;
  const rd = rev * 0.002;
  const incTax = rev * 0.172;
  const parentNp = rev * 0.494;
  const minNp = rev * 0.02;

  return {
    nodes: [
      { name: "营业总收入", category: "revenue" },
      { name: "营业成本", category: "cost" },
      { name: "毛利池", category: "pool" },
      { name: "税金及附加", category: "tax" },
      { name: "销售费用", category: "expense" },
      { name: "管理费用", category: "expense" },
      { name: "研发费用", category: "expense" },
      { name: "所得税费用", category: "tax" },
      { name: "归母净利润", category: "profit" },
      { name: "少数股东损益", category: "profit" },
    ],
    links: [
      { source: "营业总收入", target: "营业成本", value: cost.toFixed(4) },
      { source: "营业总收入", target: "毛利池", value: gross.toFixed(4) },
      { source: "毛利池", target: "税金及附加", value: tax.toFixed(4) },
      { source: "毛利池", target: "销售费用", value: sell.toFixed(4) },
      { source: "毛利池", target: "管理费用", value: admin.toFixed(4) },
      { source: "毛利池", target: "研发费用", value: rd.toFixed(4) },
      { source: "毛利池", target: "所得税费用", value: incTax.toFixed(4) },
      { source: "毛利池", target: "归母净利润", value: parentNp.toFixed(4) },
      { source: "毛利池", target: "少数股东损益", value: minNp.toFixed(4) },
    ],
  };
}

function buildBankItems(): FinancialMetricPointDTO[] {
  const years = [
    { d: "2022-12-31", ann: "2023-03-25", rev: 3447, np: 1380, yoy: 0.1508, roe: 0.1706 },
    { d: "2023-12-31", ann: "2024-03-26", rev: 3391, np: 1466, yoy: 0.0622, roe: 0.1622 },
    { d: "2024-12-31", ann: "2025-03-26", rev: 3375, np: 1484, yoy: 0.0121, roe: 0.1449 },
    { d: "2025-12-31", ann: "2026-03-25", rev: 3492, np: 1540, yoy: 0.0377, roe: 0.1418 },
  ];
  return years.map((y) => {
    const totA = 122000e8;
    const loans = 69500e8;
    const fin = 34500e8;
    const pbc = 9600e8;
    const otherA = totA - loans - fin - pbc;
    const deposits = 91200e8;
    const ib = 14800e8;
    const eq = 11400e8;
    const otherL = totA - deposits - ib - eq;

    return {
      report_date: y.d,
      announce_date: y.ann,
      report_type: "FY",
      period_scope: "FY",
      report_template: "BANK",
      formula_version: 2,
      revenue: (y.rev * 1e8).toFixed(4),
      parent_net_profit: (y.np * 1e8).toFixed(4),
      deducted_net_profit: ((y.np - 12) * 1e8).toFixed(4),
      operating_cash_flow: (y.np * 1.45 * 1e8).toFixed(4),
      free_cash_flow: null,
      revenue_yoy: "0.0345",
      parent_net_profit_yoy: y.yoy.toFixed(4),
      gross_margin: null,
      net_margin: (y.np / y.rev).toFixed(6),
      roe: y.roe.toFixed(6),
      roic: null,
      asset_turnover: "0.029000",
      equity_multiplier: "10.700000",
      debt_to_asset: "0.906500",
      ocf_to_net_profit: "1.450000",
      goodwill_to_equity: "0.008500",
      current_ratio: null,
      health_score: 84,
      health_grade: "STRONG",
      health_dimensions: {
        profitability: 88,
        growth: 68,
        cash_flow: 90,
        solvency: 85,
        quality: 86,
      },
      risk_flags: [
        {
          code: "CASH_CONVERSION",
          level: "PASS",
          title: "盈利含金量（净现比）",
          value: "1.4500",
          threshold: ">= 0.80",
          detail: "经营现金流表现稳健。",
        },
        {
          code: "GOODWILL_OVERHANG",
          level: "PASS",
          title: "商誉减值风险",
          value: "0.0085",
          threshold: "< 0.10",
          detail: "商誉占净资产低于 1%。",
        },
        {
          code: "DEDUCTED_PROFIT_DIVERGENCE",
          level: "PASS",
          title: "扣非与归母背离",
          value: "0.9920",
          threshold: ">= 0.75",
          detail: "核心主业纯度极高。",
        },
      ],
      extra_metrics: {
        parent_net_margin: (y.np / y.rev).toFixed(6),
        deducted_net_margin: ((y.np - 12) / y.rev).toFixed(6),
        deducted_to_parent_ratio: ((y.np - 12) / y.np).toFixed(6),
        roa: (y.np / 122000).toFixed(6),
        sloan_accrual_ratio: ((y.np - y.np * 1.45) / 122000).toFixed(6),
        investing_cash_flow: (-y.np * 0.25e8).toFixed(4),
        financing_cash_flow: (-y.np * 0.42e8).toFixed(4),
        net_interest_income_ratio: "0.628000",
        non_interest_income_ratio: "0.372000",
        loan_to_deposit_ratio: "0.762100",
        cost_to_income_ratio: "0.314000",
      },
      balance_structure: {
        total_assets: totA.toFixed(4),
        debt_to_asset: "0.906500",
        interest_bearing_debt_ratio: null,
        cash_and_equivalents: pbc.toFixed(4),
        short_term_debt: null,
        interest_bearing_debt: null,
        cash_to_short_debt: null,
        assets_slices: [
          {
            key: "loans_and_advances",
            label: "发放贷款及垫款",
            value: loans.toFixed(4),
            ratio: (loans / totA).toFixed(6),
          },
          {
            key: "financial_investments",
            label: "金融投资资产",
            value: fin.toFixed(4),
            ratio: (fin / totA).toFixed(6),
          },
          {
            key: "cash_and_pbc",
            label: "现金及存放央行/同业",
            value: pbc.toFixed(4),
            ratio: (pbc / totA).toFixed(6),
          },
          {
            key: "other_assets",
            label: "其他资产",
            value: otherA.toFixed(4),
            ratio: (otherA / totA).toFixed(6),
          },
        ],
        liabilities_equity_slices: [
          {
            key: "customer_deposits",
            label: "吸收存款",
            value: deposits.toFixed(4),
            ratio: (deposits / totA).toFixed(6),
            category: "non_interest",
          },
          {
            key: "interbank_bonds",
            label: "同业及发行债券",
            value: ib.toFixed(4),
            ratio: (ib / totA).toFixed(6),
            category: "interest",
          },
          {
            key: "other_liabilities",
            label: "其他负债",
            value: otherL.toFixed(4),
            ratio: (otherL / totA).toFixed(6),
            category: "non_interest",
          },
          {
            key: "total_equity",
            label: "股东权益合计",
            value: eq.toFixed(4),
            ratio: (eq / totA).toFixed(6),
            category: "equity",
          },
        ],
      },
      sankey: {
        nodes: [
          { name: "利息净收入", category: "income_source" },
          { name: "手续费及佣金净收入", category: "income_source" },
          { name: "其他非息收入", category: "income_source" },
          { name: "营业总收入", category: "revenue" },
          { name: "业务及管理费", category: "expense" },
          { name: "信用减值损失", category: "expense" },
          { name: "所得税费用", category: "tax" },
          { name: "归母净利润", category: "profit" },
        ],
        links: [
          { source: "利息净收入", target: "营业总收入", value: (y.rev * 0.628e8).toFixed(4) },
          {
            source: "手续费及佣金净收入",
            target: "营业总收入",
            value: (y.rev * 0.218e8).toFixed(4),
          },
          { source: "其他非息收入", target: "营业总收入", value: (y.rev * 0.154e8).toFixed(4) },
          { source: "营业总收入", target: "业务及管理费", value: (y.rev * 0.314e8).toFixed(4) },
          { source: "营业总收入", target: "信用减值损失", value: (y.rev * 0.132e8).toFixed(4) },
          { source: "营业总收入", target: "所得税费用", value: (y.rev * 0.11e8).toFixed(4) },
          { source: "营业总收入", target: "归母净利润", value: (y.np * 1e8).toFixed(4) },
        ],
      },
    };
  });
}

function buildGeneralItems(isBank: boolean): FinancialMetricPointDTO[] {
  if (isBank) return buildBankItems();
  const rows = [
    {
      d: "2022-12-31",
      ann: "2023-03-31",
      rev: 1275.54,
      np: 627.16,
      ded: 627.9,
      ocf: 366.99,
      yoy: 0.1653,
      pYoy: 0.1955,
      cashR: 0.56,
      stR: 0.014,
      assets: 2543,
    },
    {
      d: "2023-12-31",
      ann: "2024-04-03",
      rev: 1505.6,
      np: 747.34,
      ded: 747.53,
      ocf: 665.93,
      yoy: 0.1804,
      pYoy: 0.1916,
      cashR: 0.57,
      stR: 0.012,
      assets: 2727,
    },
    {
      d: "2024-12-31",
      ann: "2025-04-03",
      rev: 1741.44,
      np: 862.28,
      ded: 862.41,
      ocf: 924.64,
      yoy: 0.1566,
      pYoy: 0.1538,
      cashR: 0.59,
      stR: 0.011,
      assets: 2989,
    },
    {
      d: "2025-12-31",
      ann: "2026-04-02",
      rev: 1945.2,
      np: 958.4,
      ded: 956.8,
      ocf: 1024.5,
      yoy: 0.117,
      pYoy: 0.1115,
      cashR: 0.61,
      stR: 0.009,
      assets: 3260,
    },
  ];

  return rows.map((r) => {
    const fcf = r.ocf - 32;
    const balance = buildGeneralBalance(r.assets, r.cashR, r.stR);
    return {
      report_date: r.d,
      announce_date: r.ann,
      report_type: "FY",
      period_scope: "FY",
      report_template: "GENERAL",
      formula_version: 1,
      revenue: (r.rev * 1e8).toFixed(4),
      parent_net_profit: (r.np * 1e8).toFixed(4),
      deducted_net_profit: (r.ded * 1e8).toFixed(4),
      operating_cash_flow: (r.ocf * 1e8).toFixed(4),
      free_cash_flow: (fcf * 1e8).toFixed(4),
      revenue_yoy: r.yoy.toFixed(6),
      parent_net_profit_yoy: r.pYoy.toFixed(6),
      gross_margin: "0.918200",
      net_margin: (r.np / r.rev).toFixed(6),
      roe: "0.354000",
      roic: "0.482000",
      asset_turnover: (r.rev / r.assets).toFixed(6),
      equity_multiplier: "1.273900",
      debt_to_asset: balance.debt_to_asset,
      ocf_to_net_profit: (r.ocf / r.np).toFixed(6),
      goodwill_to_equity: "0.000000",
      current_ratio: "4.620000",
      health_score: 91,
      health_grade: "STRONG",
      health_dimensions: {
        profitability: 95,
        growth: 84,
        cash_flow: 94,
        solvency: 93,
        quality: 92,
      },
      risk_flags: [
        {
          code: "CASH_CONVERSION",
          level: "PASS",
          title: "盈利含金量（净现比）",
          value: (r.ocf / r.np).toFixed(4),
          threshold: ">= 0.80",
          detail: "经营现金流净额充分覆盖净利润，回款极佳。",
        },
        {
          code: "GOODWILL_OVERHANG",
          level: "PASS",
          title: "商誉减值风险",
          value: "0.0000",
          threshold: "< 0.10",
          detail: "无显著商誉包袱，减值风险极低。",
        },
        {
          code: "HIGH_CASH_HIGH_DEBT",
          level: "PASS",
          title: "存贷双高预警",
          value: `现金 ${r.cashR.toFixed(2)} / 有息债 ${(r.stR + 0.008).toFixed(3)}`,
          threshold: "避免双高",
          detail: "极高净现金结构，几乎无有息借款。",
        },
        {
          code: "DEBT_PRESSURE",
          level: "PASS",
          title: "短债偿付压力",
          value: balance.cash_to_short_debt
            ? `${Number(balance.cash_to_short_debt).toFixed(2)}x`
            : "无短债",
          threshold: ">= 1.20x",
          detail: "在手现金极度充裕覆盖全部短期债务。",
        },
        {
          code: "RECEIVABLE_INVENTORY_BLOAT",
          level: "PASS",
          title: "应收/存货膨胀",
          value: "-0.0240",
          threshold: "< 营收同比 + 0.15",
          detail: "存货与应收增长平稳匹配营收。",
        },
        {
          code: "DEDUCTED_PROFIT_DIVERGENCE",
          level: "PASS",
          title: "扣非与归母背离",
          value: (r.ded / r.np).toFixed(4),
          threshold: ">= 0.75",
          detail: "主业扣非纯度接近 100%。",
        },
      ],
      extra_metrics: {
        parent_net_margin: (r.np / r.rev).toFixed(6),
        deducted_net_margin: (r.ded / r.rev).toFixed(6),
        deducted_to_parent_ratio: (r.ded / r.np).toFixed(6),
        roa: (r.np / (r.rev * 2.1)).toFixed(6),
        sloan_accrual_ratio: ((r.np - r.ocf) / (r.rev * 2.1)).toFixed(6),
        capex_to_ocf: "0.062000",
        investing_cash_flow: (-r.rev * 0.08e8).toFixed(4),
        financing_cash_flow: (-r.np * 0.58e8).toFixed(4),
        quick_ratio: "3.450000",
        net_cash: (r.rev * 1.2e8).toFixed(4),
        interest_bearing_debt_ratio: (r.stR + 0.008).toFixed(6),
        cash_to_short_debt: balance.cash_to_short_debt,
        cash_to_revenue: "1.084000",
        selling_expense_ratio: "0.032000",
        admin_expense_ratio: "0.048000",
        rd_expense_ratio: "0.002100",
        finance_expense_ratio: "-0.009500",
        period_expense_ratio: "0.072600",
        revenue_cagr_3y: "0.118000",
        profit_cagr_3y: "0.129000",
        receivable_yoy: "0.062000",
        inventory_yoy: "0.084000",
        contract_liab_to_revenue: "0.096000",
        inventory_turnover_days: "1120.50",
        receivable_turnover_days: "1.80",
        payable_turnover_days: "96.40",
        cash_conversion_cycle: "1025.90",
      },
      balance_structure: balance,
      sankey: buildGeneralSankey(r.rev),
    };
  });
}

export function getDemoFinancialMetrics(
  assetId: string,
  periodScope: "FY" | "SINGLE_Q" | "TTM" | "CUMULATIVE",
  reportTemplate: string,
): FinancialMetricsResponse {
  const isBank =
    reportTemplate === "BANK" || assetId.startsWith("600036") || assetId.startsWith("000001");
  const base = buildGeneralItems(isBank);
  const scale = periodScope === "SINGLE_Q" ? 0.25 : 1;
  const items = base.map((item) => ({
    ...item,
    period_scope: periodScope,
    revenue: item.revenue ? (Number(item.revenue) * scale).toFixed(4) : null,
    parent_net_profit: item.parent_net_profit
      ? (Number(item.parent_net_profit) * scale).toFixed(4)
      : null,
    deducted_net_profit: item.deducted_net_profit
      ? (Number(item.deducted_net_profit) * scale).toFixed(4)
      : null,
    operating_cash_flow: item.operating_cash_flow
      ? (Number(item.operating_cash_flow) * scale).toFixed(4)
      : null,
    free_cash_flow: item.free_cash_flow ? (Number(item.free_cash_flow) * scale).toFixed(4) : null,
  }));
  return {
    asset_id: assetId,
    report_template: isBank ? "BANK" : "GENERAL",
    period_scope: periodScope,
    items,
    freshness: DEMO_FRESHNESS,
  };
}

export function getDemoFinancialSummary(
  assetId: string,
  periodScope: "TTM" | "FY" | "SINGLE_Q",
  reportTemplate: string,
): FinancialSummaryResponse {
  const metricsResp = getDemoFinancialMetrics(assetId, periodScope, reportTemplate);
  const latest = metricsResp.items?.[metricsResp.items.length - 1] ?? null;
  return {
    asset_id: assetId,
    report_template: metricsResp.report_template,
    period_scope: periodScope,
    latest_report_date: latest?.report_date ?? null,
    announce_date: latest?.announce_date ?? null,
    formula_version: 1,
    health_score: latest?.health_score ?? null,
    health_grade: latest?.health_grade ?? null,
    health_dimensions: latest?.health_dimensions ?? null,
    risk_flags: latest?.risk_flags ?? [],
    headline_metrics: latest,
    balance_structure: latest?.balance_structure ?? null,
    sankey: latest?.sankey ?? null,
    freshness: DEMO_FRESHNESS,
  };
}

export function getDemoFinancialStatements(
  assetId: string,
  statementType: "BALANCE_SHEET" | "INCOME_STATEMENT" | "CASH_FLOW",
  view: "CUMULATIVE" | "SINGLE_Q",
): FinancialStatementsResponse {
  const periods = [
    {
      report_date: "2025-12-31",
      announce_date: "2026-04-02",
      report_type: "FY" as const,
      source_provider: "demo",
    },
    {
      report_date: "2024-12-31",
      announce_date: "2025-04-03",
      report_type: "FY" as const,
      source_provider: "demo",
    },
    {
      report_date: "2023-12-31",
      announce_date: "2024-04-03",
      report_type: "FY" as const,
      source_provider: "demo",
    },
  ];
  const mult = view === "SINGLE_Q" && statementType !== "BALANCE_SHEET" ? 0.25 : 1;
  const rowsByType = {
    INCOME_STATEMENT: [
      {
        key: "total_operating_revenue",
        label: "营业总收入",
        group: "营业收入",
        is_highlight: true,
        depth: 0,
        base: [1945.2, 1741.44, 1505.6],
        yoy: ["0.117000", "0.156600", "0.180400"],
      },
      {
        key: "operating_cost",
        label: "营业成本",
        group: "营业成本与费用",
        is_highlight: false,
        depth: 1,
        base: [159.5, 141.2, 121.0],
        yoy: ["0.129600", "0.166900", "0.152000"],
      },
      {
        key: "selling_expense",
        label: "销售费用",
        group: "期间费用",
        is_highlight: false,
        depth: 1,
        base: [64.2, 56.4, 46.5],
        yoy: ["0.138300", "0.212900", "0.194000"],
      },
      {
        key: "admin_expense",
        label: "管理费用",
        group: "期间费用",
        is_highlight: false,
        depth: 1,
        base: [95.3, 86.2, 78.1],
        yoy: ["0.105600", "0.103700", "0.089000"],
      },
      {
        key: "parent_net_profit",
        label: "归属于母公司股东的净利润",
        group: "净利润",
        is_highlight: true,
        depth: 1,
        base: [958.4, 862.28, 747.34],
        yoy: ["0.111500", "0.153800", "0.191600"],
      },
    ],
    BALANCE_SHEET: [
      {
        key: "total_assets",
        label: "资产总计",
        group: "资产合计",
        is_highlight: true,
        depth: 0,
        base: [3260.0, 2989.0, 2727.0],
        yoy: ["0.090700", "0.096100", "0.072400"],
      },
      {
        key: "cash_and_equivalents",
        label: "货币资金",
        group: "流动资产",
        is_highlight: true,
        depth: 1,
        base: [1988.6, 1763.5, 1554.4],
        yoy: ["0.127600", "0.134500", "0.092000"],
      },
      {
        key: "inventory",
        label: "存货",
        group: "流动资产",
        is_highlight: true,
        depth: 1,
        base: [570.5, 523.0, 464.0],
        yoy: ["0.090800", "0.127200", "0.114000"],
      },
      {
        key: "total_liabilities",
        label: "负债合计",
        group: "负债合计",
        is_highlight: true,
        depth: 0,
        base: [599.8, 562.0, 521.0],
        yoy: ["0.067300", "0.078700", "0.054000"],
      },
      {
        key: "parent_equity",
        label: "归属于母公司股东权益",
        group: "股东权益",
        is_highlight: true,
        depth: 1,
        base: [2559.1, 2346.4, 2131.0],
        yoy: ["0.090700", "0.101100", "0.089000"],
      },
    ],
    CASH_FLOW: [
      {
        key: "sales_cash_received",
        label: "销售商品、提供劳务收到的现金",
        group: "经营现金流",
        is_highlight: true,
        depth: 1,
        base: [2108.6, 1882.4, 1621.5],
        yoy: ["0.120200", "0.160900", "0.158000"],
      },
      {
        key: "operating_cash_flow",
        label: "经营活动产生的现金流量净额",
        group: "经营现金流",
        is_highlight: true,
        depth: 0,
        base: [1024.5, 924.64, 665.93],
        yoy: ["0.108000", "0.388500", "0.814600"],
      },
      {
        key: "capex",
        label: "购建固定/无形/长期资产支付的现金",
        group: "投资现金流",
        is_highlight: true,
        depth: 1,
        base: [32.0, 31.8, 28.4],
        yoy: ["0.006300", "0.119700", "-0.051000"],
      },
    ],
  }[statementType];

  return {
    asset_id: assetId,
    statement_type: statementType,
    view: statementType === "BALANCE_SHEET" ? "CUMULATIVE" : view,
    periods,
    rows: rowsByType.map((r) => ({
      key: r.key,
      label: r.label,
      group: r.group,
      is_highlight: r.is_highlight,
      depth: r.depth,
      values: Object.fromEntries(
        periods.map((p, idx) => [p.report_date, (r.base[idx] * 1e8 * mult).toFixed(4)]),
      ),
      yoy_values: Object.fromEntries(periods.map((p, idx) => [p.report_date, r.yoy[idx]])),
    })),
    has_more_history: true,
    freshness: DEMO_FRESHNESS,
  };
}
