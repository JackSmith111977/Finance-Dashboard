import type {
  DividendsResponse,
  FinancialPeersResponse,
  RevenueBreakdownResponse,
  RevenueCategoryType,
} from "./api/operations-api";

const DEMO_FRESHNESS = {
  source_mode: "EOD" as const,
  as_of: "2026-09-30",
  as_of_time: "2026-12-23T15:00:00Z",
  is_stale: false,
  sync_status: "READY" as const,
  retry_after_sec: null,
};

export function getDemoRevenueBreakdown(
  assetId: string,
  categoryType: RevenueCategoryType,
): RevenueBreakdownResponse {
  if (categoryType === "REGION") {
    return {
      asset_id: assetId,
      category_type: "REGION",
      selected_report_date: "2025-12-31",
      available_dates: ["2025-12-31", "2024-12-31", "2023-12-31"],
      items: [
        {
          item_name: "国内市场",
          revenue: "166800000000",
          revenue_ratio: "0.971200",
          cost: "13200000000",
          gross_margin: "0.920863",
        },
        {
          item_name: "海外市场",
          revenue: "4940000000",
          revenue_ratio: "0.028800",
          cost: "460000000",
          gross_margin: "0.906883",
        },
      ],
      history_series: [
        {
          report_date: "2023-12-31",
          items: [
            { item_name: "国内市场", revenue: "143300000000", revenue_ratio: "0.970200" },
            { item_name: "海外市场", revenue: "4400000000", revenue_ratio: "0.029800" },
          ],
        },
        {
          report_date: "2024-12-31",
          items: [
            { item_name: "国内市场", revenue: "160200000000", revenue_ratio: "0.969800" },
            { item_name: "海外市场", revenue: "4980000000", revenue_ratio: "0.030200" },
          ],
        },
        {
          report_date: "2025-12-31",
          items: [
            { item_name: "国内市场", revenue: "166800000000", revenue_ratio: "0.971200" },
            { item_name: "海外市场", revenue: "4940000000", revenue_ratio: "0.028800" },
          ],
        },
      ],
      freshness: DEMO_FRESHNESS,
    };
  }
  if (categoryType === "INDUSTRY") {
    return {
      asset_id: assetId,
      category_type: "INDUSTRY",
      selected_report_date: "2025-12-31",
      available_dates: ["2025-12-31", "2024-12-31"],
      items: [
        {
          item_name: "酒类",
          revenue: "171200000000",
          revenue_ratio: "0.996800",
          cost: "13600000000",
          gross_margin: "0.920561",
        },
        {
          item_name: "其他业务",
          revenue: "540000000",
          revenue_ratio: "0.003200",
          cost: "60000000",
          gross_margin: "0.888889",
        },
      ],
      history_series: [
        {
          report_date: "2024-12-31",
          items: [
            { item_name: "酒类", revenue: "164500000000", revenue_ratio: "0.995800" },
            { item_name: "其他业务", revenue: "680000000", revenue_ratio: "0.004200" },
          ],
        },
        {
          report_date: "2025-12-31",
          items: [
            { item_name: "酒类", revenue: "171200000000", revenue_ratio: "0.996800" },
            { item_name: "其他业务", revenue: "540000000", revenue_ratio: "0.003200" },
          ],
        },
      ],
      freshness: DEMO_FRESHNESS,
    };
  }
  return {
    asset_id: assetId,
    category_type: "PRODUCT",
    selected_report_date: "2025-12-31",
    available_dates: ["2025-12-31", "2024-12-31", "2023-12-31", "2022-12-31"],
    items: [
      {
        item_name: "核心主营产品 A",
        revenue: "145900000000",
        revenue_ratio: "0.849500",
        cost: "8600000000",
        gross_margin: "0.941056",
      },
      {
        item_name: "系列产品 B",
        revenue: "25300000000",
        revenue_ratio: "0.147300",
        cost: "5000000000",
        gross_margin: "0.802372",
      },
      {
        item_name: "其他业务",
        revenue: "540000000",
        revenue_ratio: "0.003200",
        cost: "60000000",
        gross_margin: "0.888889",
      },
    ],
    history_series: [
      {
        report_date: "2022-12-31",
        items: [
          { item_name: "核心主营产品 A", revenue: "107800000000", revenue_ratio: "0.870000" },
          { item_name: "系列产品 B", revenue: "15900000000", revenue_ratio: "0.128000" },
          { item_name: "其他业务", revenue: "250000000", revenue_ratio: "0.002000" },
        ],
      },
      {
        report_date: "2023-12-31",
        items: [
          { item_name: "核心主营产品 A", revenue: "126500000000", revenue_ratio: "0.856500" },
          { item_name: "系列产品 B", revenue: "20600000000", revenue_ratio: "0.139500" },
          { item_name: "其他业务", revenue: "600000000", revenue_ratio: "0.004000" },
        ],
      },
      {
        report_date: "2024-12-31",
        items: [
          { item_name: "核心主营产品 A", revenue: "140100000000", revenue_ratio: "0.848200" },
          { item_name: "系列产品 B", revenue: "24500000000", revenue_ratio: "0.148300" },
          { item_name: "其他业务", revenue: "580000000", revenue_ratio: "0.003500" },
        ],
      },
      {
        report_date: "2025-12-31",
        items: [
          { item_name: "核心主营产品 A", revenue: "145900000000", revenue_ratio: "0.849500" },
          { item_name: "系列产品 B", revenue: "25300000000", revenue_ratio: "0.147300" },
          { item_name: "其他业务", revenue: "540000000", revenue_ratio: "0.003200" },
        ],
      },
    ],
    freshness: DEMO_FRESHNESS,
  };
}

export function getDemoDividends(assetId: string, isEtf: boolean): DividendsResponse {
  if (isEtf) {
    return {
      asset_id: assetId,
      asset_type: "ETF",
      cumulative_cash_per_share: "0.880000",
      latest_ttm_dividend_yield: "0.030000",
      annual_summary: [
        { year: 2022, total_cash_per_share: "0.064000", event_count: 1 },
        { year: 2023, total_cash_per_share: "0.069000", event_count: 1 },
        { year: 2024, total_cash_per_share: "0.075000", event_count: 1 },
        { year: 2025, total_cash_per_share: "0.088000", event_count: 1 },
        { year: 2026, total_cash_per_share: "0.123000", event_count: 1 },
      ],
      events: [
        {
          report_date: null,
          announce_date: null,
          record_date: null,
          ex_dividend_date: "2026-01-19",
          pay_date: null,
          event_type: "ETF_CASH",
          cash_dividend_per_share: "0.123000",
          bonus_share_per_10: null,
          transfer_share_per_10: null,
          plan_desc: "每份派现0.123元（累计0.88元）",
          provider: "sina",
        },
        {
          report_date: null,
          announce_date: null,
          record_date: null,
          ex_dividend_date: "2025-06-18",
          pay_date: null,
          event_type: "ETF_CASH",
          cash_dividend_per_share: "0.088000",
          bonus_share_per_10: null,
          transfer_share_per_10: null,
          plan_desc: "每份派现0.088元（累计0.757元）",
          provider: "sina",
        },
        {
          report_date: null,
          announce_date: null,
          record_date: null,
          ex_dividend_date: "2024-01-18",
          pay_date: null,
          event_type: "ETF_CASH",
          cash_dividend_per_share: "0.075000",
          bonus_share_per_10: null,
          transfer_share_per_10: null,
          plan_desc: "每份派现0.075元（累计0.669元）",
          provider: "sina",
        },
      ],
      freshness: DEMO_FRESHNESS,
    };
  }
  return {
    asset_id: assetId,
    asset_type: "STOCK",
    cumulative_cash_per_share: "256.820000",
    latest_ttm_dividend_yield: "0.036500",
    annual_summary: [
      { year: 2022, total_cash_per_share: "43.580000", event_count: 2 },
      { year: 2023, total_cash_per_share: "44.980000", event_count: 2 },
      { year: 2024, total_cash_per_share: "54.760000", event_count: 2 },
      { year: 2025, total_cash_per_share: "51.630000", event_count: 2 },
      { year: 2026, total_cash_per_share: "28.020000", event_count: 1 },
    ],
    events: [
      {
        report_date: "2025-12-31",
        announce_date: "2026-06-22",
        record_date: "2026-06-25",
        ex_dividend_date: "2026-06-26",
        pay_date: "2026-06-26",
        event_type: "CASH",
        cash_dividend_per_share: "28.024230",
        bonus_share_per_10: null,
        transfer_share_per_10: null,
        plan_desc: "10派280.2423元(含税)",
        provider: "cninfo",
      },
      {
        report_date: "2025-09-30",
        announce_date: "2025-12-11",
        record_date: "2025-12-18",
        ex_dividend_date: "2025-12-19",
        pay_date: "2025-12-19",
        event_type: "CASH",
        cash_dividend_per_share: "23.957000",
        bonus_share_per_10: null,
        transfer_share_per_10: null,
        plan_desc: "10派239.57元(含税)",
        provider: "cninfo",
      },
      {
        report_date: "2024-12-31",
        announce_date: "2025-06-20",
        record_date: "2025-06-25",
        ex_dividend_date: "2025-06-26",
        pay_date: "2025-06-26",
        event_type: "CASH",
        cash_dividend_per_share: "27.673000",
        bonus_share_per_10: null,
        transfer_share_per_10: null,
        plan_desc: "10派276.73元(含税)",
        provider: "cninfo",
      },
    ],
    freshness: DEMO_FRESHNESS,
  };
}

export function getDemoPeers(assetId: string, assetName: string): FinancialPeersResponse {
  return {
    asset_id: assetId,
    industry_name: "白酒",
    period_scope: "TTM",
    is_custom_peers: false,
    target: {
      asset_id: assetId,
      name: assetName,
      industry_name: "白酒",
      report_date: "2026-09-30",
      roe: "0.338000",
      gross_margin: "0.916000",
      net_margin: "0.512000",
      revenue_yoy: "0.105000",
      parent_net_profit_yoy: "0.112000",
      ocf_to_net_profit: "1.060000",
      debt_to_asset: "0.192000",
      pe_ttm: "19.8",
      pb: "7.2",
      dividend_yield: "0.036500",
      total_market_cap: "1800000000000",
      health_score: 91,
      sync_status: "READY",
    },
    peers: [
      {
        asset_id: "000858.SZSE",
        name: "五粮液",
        industry_name: "白酒",
        report_date: "2026-09-30",
        roe: "0.228000",
        gross_margin: "0.768000",
        net_margin: "0.354000",
        revenue_yoy: "0.068000",
        parent_net_profit_yoy: "0.052000",
        ocf_to_net_profit: "1.120000",
        debt_to_asset: "0.245000",
        pe_ttm: "14.5",
        pb: "3.4",
        dividend_yield: "0.041000",
        total_market_cap: "490000000000",
        health_score: 84,
        sync_status: "READY",
      },
      {
        asset_id: "000568.SZSE",
        name: "泸州老窖",
        industry_name: "白酒",
        report_date: "2026-09-30",
        roe: "0.289000",
        gross_margin: "0.879000",
        net_margin: "0.431000",
        revenue_yoy: "0.042000",
        parent_net_profit_yoy: "0.038000",
        ocf_to_net_profit: "0.980000",
        debt_to_asset: "0.296000",
        pe_ttm: "13.2",
        pb: "3.9",
        dividend_yield: "0.039000",
        total_market_cap: "185000000000",
        health_score: 81,
        sync_status: "READY",
      },
    ],
    freshness: DEMO_FRESHNESS,
  };
}
