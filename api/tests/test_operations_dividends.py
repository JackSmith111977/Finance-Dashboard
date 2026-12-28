"""主营构成、分红送配、TTM 股息率反哺与同业横向对比离线单元测试。"""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal

from app.modules.assets.models import Asset
from app.modules.financials.models import Dividend, FinancialMetric, RevenueBreakdown
from app.modules.financials.operations_sync import (
    backfill_ttm_dividend_yield,
    compute_ttm_dividend_yield_series,
)
from app.modules.market.models import DailyQuote
from app.plugins.providers.operations_provider import (
    normalize_cninfo_dividend_rows,
    normalize_em_dividend_rows,
    normalize_etf_dividend_rows,
    normalize_revenue_breakdown_rows,
    parse_cninfo_report_period,
)
from tests.asgi_helper import asgi_request
from tests.db_helper import build_test_app_with_db, create_sqlite_test_session


def test_parse_cninfo_report_period() -> None:
    import pandas as pd

    from app.modules.financials.canonical import parse_report_date

    assert parse_cninfo_report_period("2024年报") == date(2024, 12, 31)
    assert parse_cninfo_report_period("2024中报") == date(2024, 6, 30)
    assert parse_cninfo_report_period("2024三季报") == date(2024, 9, 30)
    assert parse_cninfo_report_period("2025一季报") == date(2025, 3, 31)
    assert parse_cninfo_report_period("2024-12-31") == date(2024, 12, 31)
    assert parse_cninfo_report_period("未知") is None
    assert parse_cninfo_report_period(pd.NaT) is None
    assert parse_report_date(pd.NaT) is None


def test_normalize_revenue_breakdown_rows() -> None:
    rows = [
        {
            "报告日期": date(2025, 12, 31),
            "分类类型": "按产品分类",
            "主营构成": "茅台酒",
            "主营收入": 145000000000.0,
            "收入比例": 0.85,
            "主营成本": 8500000000.0,
            "毛利率": 0.941379,
        },
        {
            "报告日期": date(2025, 12, 31),
            "分类类型": "按地区分类",
            "主营构成": "国内",
            "主营收入": 165000000000.0,
            "收入比例": 97.5,  # 异常百分数兜底折算
            "主营成本": float("nan"),
            "毛利率": float("nan"),
        },
        {
            "报告日期": date(2025, 12, 31),
            "分类类型": "未知分类",
            "主营构成": "跳过",
            "主营收入": 100.0,
        },
    ]
    records = normalize_revenue_breakdown_rows(rows)
    assert len(records) == 2
    by_name = {r.item_name: r for r in records}
    assert by_name["茅台酒"].category_type == "PRODUCT"
    assert by_name["茅台酒"].revenue_ratio == Decimal("0.850000")
    assert by_name["茅台酒"].gross_margin == Decimal("0.941379")
    assert by_name["国内"].category_type == "REGION"
    assert by_name["国内"].revenue_ratio == Decimal("0.975000")
    assert by_name["国内"].cost is None


def test_normalize_stock_and_etf_dividends() -> None:
    cninfo_rows = [
        {
            "报告时间": "2024年报",
            "实施方案公告日期": date(2025, 6, 20),
            "股权登记日": date(2025, 6, 25),
            "除权日": date(2025, 6, 26),
            "派息日": date(2025, 6, 26),
            "派息比例": 276.73,
            "送股比例": float("nan"),
            "转增比例": float("nan"),
            "实施方案分红说明": "10派276.73元(含税)",
        },
        {
            "报告时间": "2023中报",
            "实施方案公告日期": date(2023, 8, 15),
            "除权日": date(2023, 8, 25),
            "派息比例": 10.0,
            "送股比例": 2.0,
            "转增比例": 3.0,
            "实施方案分红说明": "10送2转3派10元",
        },
        {
            "报告时间": "2022年报",
            "派息比例": 0.0,
            "送股比例": 0.0,
            "转增比例": 0.0,
        },
    ]
    cn_recs = normalize_cninfo_dividend_rows(cninfo_rows)
    assert len(cn_recs) == 2
    assert cn_recs[0].event_type == "CASH"
    assert cn_recs[0].cash_dividend_per_share == Decimal("27.673000")
    assert cn_recs[0].report_date == date(2024, 12, 31)
    assert cn_recs[1].event_type == "MIXED"
    assert cn_recs[1].bonus_share_per_10 == Decimal("2.0000")
    assert cn_recs[1].transfer_share_per_10 == Decimal("3.0000")

    em_rows = [
        {"报告期": date(2024, 12, 31), "方案进度": "不分配不转增", "现金分红-现金分红比例": 0},
        {
            "报告期": date(2025, 6, 30),
            "方案进度": "实施分配",
            "现金分红-现金分红比例": 15.5,
            "除权除息日": date(2025, 9, 10),
            "现金分红-现金分红比例描述": "10派15.5元",
        },
    ]
    em_recs = normalize_em_dividend_rows(em_rows)
    assert len(em_recs) == 1
    assert em_recs[0].provider == "em_f10"
    assert em_recs[0].cash_dividend_per_share == Decimal("1.550000")

    etf_rows = [
        {"日期": date(2024, 1, 18), "累计分红": 0.669},
        {"日期": date(2025, 6, 18), "累计分红": 0.757},
        {"日期": date(2025, 7, 1), "累计分红": 0.757},  # 无新增分红跳过
        {"日期": date(2026, 1, 19), "累计分红": 0.880},
    ]
    etf_recs = normalize_etf_dividend_rows(etf_rows)
    assert len(etf_recs) == 3
    assert [r.cash_dividend_per_share for r in etf_recs] == [
        Decimal("0.669000"),
        Decimal("0.088000"),
        Decimal("0.123000"),
    ]
    assert all(r.event_type == "ETF_CASH" and r.provider == "sina" for r in etf_recs)


def test_compute_ttm_dividend_yield_window_boundaries() -> None:
    events = [
        (date(2025, 1, 10), Decimal("10")),
        (date(2025, 7, 10), Decimal("5")),
    ]
    quotes = [
        (date(2025, 1, 9), Decimal("100")),  # 除权前一日 -> 0
        (date(2025, 1, 10), Decimal("100")),  # 除权当日计入 -> 10%
        (date(2025, 7, 10), Decimal("100")),  # 双次累加 -> 15%
        (date(2026, 1, 10), Decimal("100")),  # 恰好 T-365 天，剔除 2025-01-10 -> 5%
        (date(2026, 7, 10), Decimal("100")),  # 全部滑出窗口 -> 0
        (date(2026, 7, 11), Decimal("0")),  # 收盘价 <= 0 保护跳过
    ]
    series = compute_ttm_dividend_yield_series(quotes, events)
    assert series[date(2025, 1, 9)] == Decimal("0")
    assert series[date(2025, 1, 10)] == Decimal("0.100000")
    assert series[date(2025, 7, 10)] == Decimal("0.150000")
    assert series[date(2026, 1, 10)] == Decimal("0.050000")
    assert series[date(2026, 7, 10)] == Decimal("0")
    assert date(2026, 7, 11) not in series


def _seed_ops_fixture(db) -> None:
    stocks = [
        Asset(
            asset_id="600519.SSE",
            market="CN",
            exchange="SSE",
            symbol="600519",
            name="贵州茅台",
            asset_type="STOCK",
            report_template="GENERAL",
            industry_name="白酒",
            is_active=True,
        ),
        Asset(
            asset_id="000858.SZSE",
            market="CN",
            exchange="SZSE",
            symbol="000858",
            name="五粮液",
            asset_type="STOCK",
            report_template="GENERAL",
            industry_name="白酒",
            is_active=True,
        ),
        Asset(
            asset_id="000568.SZSE",
            market="CN",
            exchange="SZSE",
            symbol="000568",
            name="泸州老窖",
            asset_type="STOCK",
            report_template="GENERAL",
            industry_name="白酒",
            is_active=True,
        ),
        Asset(
            asset_id="510300.SSE",
            market="CN",
            exchange="SSE",
            symbol="510300",
            name="沪深300ETF",
            asset_type="ETF",
            is_active=True,
        ),
        Asset(
            asset_id="000300.SSE",
            market="CN",
            exchange="SSE",
            symbol="000300",
            name="沪深300",
            asset_type="INDEX",
            is_active=True,
        ),
    ]
    db.add_all(stocks)
    db.add_all(
        [
            RevenueBreakdown(
                asset_id="600519.SSE",
                report_date=date(2025, 12, 31),
                category_type="PRODUCT",
                item_name="茅台酒",
                revenue=Decimal("145000000000"),
                cost=Decimal("8500000000"),
                revenue_ratio=Decimal("0.850000"),
                gross_margin=Decimal("0.941379"),
            ),
            RevenueBreakdown(
                asset_id="600519.SSE",
                report_date=date(2025, 12, 31),
                category_type="PRODUCT",
                item_name="系列酒",
                revenue=Decimal("25000000000"),
                cost=Decimal("5000000000"),
                revenue_ratio=Decimal("0.150000"),
                gross_margin=Decimal("0.800000"),
            ),
            Dividend(
                asset_id="600519.SSE",
                report_date=date(2025, 12, 31),
                ex_dividend_date=date(2026, 6, 26),
                event_type="CASH",
                cash_dividend_per_share=Decimal("28.000000"),
                plan_desc="10派280元",
                provider="cninfo",
            ),
            Dividend(
                asset_id="600519.SSE",
                report_date=date(2025, 9, 30),
                ex_dividend_date=date(2025, 12, 19),
                event_type="CASH",
                cash_dividend_per_share=Decimal("24.000000"),
                plan_desc="10派240元",
                provider="cninfo",
            ),
            Dividend(
                asset_id="510300.SSE",
                ex_dividend_date=date(2026, 1, 19),
                event_type="ETF_CASH",
                cash_dividend_per_share=Decimal("0.123000"),
                plan_desc="每份派现0.123元",
                provider="sina",
            ),
            DailyQuote(
                asset_id="600519.SSE",
                trade_date=date(2026, 7, 1),
                close=Decimal("1300"),
                pe_ttm=Decimal("19.5"),
                pb=Decimal("7.1"),
                total_market_cap=Decimal("1600000000000"),
            ),
            DailyQuote(
                asset_id="000858.SZSE",
                trade_date=date(2026, 7, 1),
                close=Decimal("120"),
                pe_ttm=Decimal("15.2"),
                pb=Decimal("3.4"),
                total_market_cap=Decimal("460000000000"),
            ),
            DailyQuote(
                asset_id="510300.SSE",
                trade_date=date(2026, 7, 1),
                close=Decimal("4.100"),
            ),
            FinancialMetric(
                asset_id="600519.SSE",
                period_scope="TTM",
                report_date=date(2026, 3, 31),
                roe=Decimal("0.340000"),
                gross_margin=Decimal("0.915000"),
                net_margin=Decimal("0.510000"),
                revenue_yoy=Decimal("0.110000"),
                ocf_to_net_profit=Decimal("1.080000"),
                debt_to_asset=Decimal("0.190000"),
                health_score=90,
                updated_at=datetime.now(UTC),
            ),
            FinancialMetric(
                asset_id="000858.SZSE",
                period_scope="TTM",
                report_date=date(2026, 3, 31),
                roe=Decimal("0.220000"),
                gross_margin=Decimal("0.770000"),
                net_margin=Decimal("0.360000"),
                revenue_yoy=Decimal("0.070000"),
                ocf_to_net_profit=Decimal("1.150000"),
                debt_to_asset=Decimal("0.250000"),
                health_score=82,
                updated_at=datetime.now(UTC),
            ),
        ]
    )
    db.commit()


def test_backfill_and_operations_rest_endpoints() -> None:
    db = create_sqlite_test_session()
    try:
        _seed_ops_fixture(db)
        updated = backfill_ttm_dividend_yield(db, "600519.SSE")
        db.commit()
        assert updated == 1
        backfill_ttm_dividend_yield(db, "510300.SSE")
        db.commit()

        app = build_test_app_with_db(db)

        # 1. 主营构成
        resp = asgi_request(
            app,
            "GET",
            "/api/v1/assets/600519.SSE/operations/revenue-breakdown?category_type=PRODUCT",
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["selected_report_date"] == "2025-12-31"
        assert len(body["items"]) == 2
        assert body["items"][0]["item_name"] == "茅台酒"
        assert len(body["history_series"]) == 1

        # ETF 请求主营构成 -> 400
        resp_etf_rev = asgi_request(
            app,
            "GET",
            "/api/v1/assets/510300.SSE/operations/revenue-breakdown",
        )
        assert resp_etf_rev.status_code == 400
        assert resp_etf_rev.json()["error_code"] == "FINANCIALS_NOT_APPLICABLE"

        # 2. 个股与 ETF 分红（含已反哺的 TTM 股息率）
        resp_div = asgi_request(
            app,
            "GET",
            "/api/v1/assets/600519.SSE/operations/dividends",
        )
        assert resp_div.status_code == 200
        body_div = resp_div.json()
        assert Decimal(body_div["cumulative_cash_per_share"]) == Decimal("52.000000")
        assert Decimal(body_div["latest_ttm_dividend_yield"]) == Decimal("0.040000")
        assert len(body_div["annual_summary"]) == 2

        resp_etf_div = asgi_request(
            app,
            "GET",
            "/api/v1/assets/510300.SSE/operations/dividends",
        )
        assert resp_etf_div.status_code == 200
        body_etf_div = resp_etf_div.json()
        assert body_etf_div["asset_type"] == "ETF"
        assert Decimal(body_etf_div["latest_ttm_dividend_yield"]) == Decimal("0.030000")

        # 指数请求分红 -> 400
        resp_idx = asgi_request(app, "GET", "/api/v1/assets/000300.SSE/operations/dividends")
        assert resp_idx.status_code == 400

        # 3. 同业对比：默认库内同行业 + 自定义对标
        resp_peer = asgi_request(
            app,
            "GET",
            "/api/v1/assets/600519.SSE/financials/peers?period_scope=TTM",
        )
        assert resp_peer.status_code == 200
        body_peer = resp_peer.json()
        assert body_peer["is_custom_peers"] is False
        assert body_peer["target"]["asset_id"] == "600519.SSE"
        assert Decimal(body_peer["target"]["dividend_yield"]) == Decimal("0.040000")
        assert len(body_peer["peers"]) == 2
        assert body_peer["peers"][0]["asset_id"] == "000858.SZSE"

        resp_custom = asgi_request(
            app,
            "GET",
            "/api/v1/assets/600519.SSE/financials/peers?peer_asset_ids=000568.SZSE,600519.SSE,000858.SZSE",
        )
        assert resp_custom.status_code == 200
        body_custom = resp_custom.json()
        assert body_custom["is_custom_peers"] is True
        assert [p["asset_id"] for p in body_custom["peers"]] == ["000568.SZSE", "000858.SZSE"]
    finally:
        db.close()


def test_peer_item_spot_valuation_and_ttm_yield_fallback() -> None:
    """验证对标股尚无历史日线时，可融合实时快照 PE/PB/总市值并按分红兜底算出 TTM 股息率。"""
    from app.modules.financials.peers_service import _build_peer_item

    asset = Asset(
        asset_id="000568.SZSE",
        market="CN",
        exchange="SZSE",
        symbol="000568",
        name="泸州老窖",
        asset_type="STOCK",
        industry_name="白酒",
    )
    item = _build_peer_item(
        asset=asset,
        metric=None,
        quote=None,
        spot={
            "close": Decimal("125.00"),
            "pe_ttm": Decimal("13.80"),
            "pb": Decimal("4.10"),
            "total_market_cap": Decimal("183000000000"),
        },
        ttm_cash_div=Decimal("5.000000"),
        has_any_div=True,
        sync_status="READY",
    )
    assert item.pe_ttm == Decimal("13.80")
    assert item.pb == Decimal("4.10")
    assert item.total_market_cap == Decimal("183000000000")
    assert item.dividend_yield == Decimal("0.040000")


def test_empty_result_success_respects_cooldown_without_syncing_loop() -> None:
    """回归：无分红 ETF/空财报同步 SUCCESS 后 24h 内返回 UP_TO_DATE，不陷入死循环。"""
    from datetime import timedelta

    from app.modules.assets.models import SyncState
    from app.modules.financials.operations_sync import (
        DIVIDEND_DATA_TYPE,
        evaluate_operations_sync_need,
    )
    from app.modules.financials.sync_service import (
        FINANCIAL_DATA_TYPE,
        evaluate_financial_sync_need,
    )

    now = datetime(2026, 12, 28, 9, 0, tzinfo=UTC)
    div_state = SyncState(
        target_key="515880.SSE",
        data_type=DIVIDEND_DATA_TYPE,
        provider="sina",
        status="SUCCESS",
        retry_count=0,
        last_attempt_at=now - timedelta(seconds=10),
        last_success_at=now - timedelta(seconds=10),
    )
    assert (
        evaluate_operations_sync_need(
            "515880.SSE",
            DIVIDEND_DATA_TYPE,
            has_local_data=False,
            state=div_state,
            now=now,
        )
        == "UP_TO_DATE"
    )
    # 超过 24 小时空结果冷却窗后重新触发复检
    assert (
        evaluate_operations_sync_need(
            "515880.SSE",
            DIVIDEND_DATA_TYPE,
            has_local_data=False,
            state=div_state,
            now=now + timedelta(hours=25),
        )
        == "SHOULD_SYNC"
    )

    fin_state = SyncState(
        target_key="688999.SSE",
        data_type=FINANCIAL_DATA_TYPE,
        provider="akshare",
        status="SUCCESS",
        retry_count=0,
        last_attempt_at=now - timedelta(minutes=5),
        last_success_at=now - timedelta(minutes=5),
    )
    assert (
        evaluate_financial_sync_need(
            "688999.SSE",
            has_local_statements=False,
            state=fin_state,
            now=now,
        )
        == "UP_TO_DATE"
    )


def test_ttm_dividend_yield_with_bonus_and_transfer_share_dilution() -> None:
    """回归：TTM 股息率跨送转股（10 转 10）与同日派现送转时严格按股本稀释折算，不翻倍失真。"""
    from app.modules.financials.operations_sync import compute_ttm_dividend_yield_series

    # 场景 1：2025-06 派现 1.0 元，2025-09 10 转 10（股本翻倍，股价从 20 变 10）
    quotes = [
        (date(2025, 6, 1), Decimal("20.00")),
        (date(2025, 10, 1), Decimal("10.00")),
    ]
    yields = compute_ttm_dividend_yield_series(
        quotes,
        cash_events=[(date(2025, 6, 1), Decimal("1.00"))],
        split_events=[(date(2025, 9, 1), Decimal("2.0"))],
    )
    assert yields[date(2025, 6, 1)] == Decimal("0.050000")
    assert yields[date(2025, 10, 1)] == Decimal("0.050000")

    # 场景 2：同日实施「10 派 10 元转 10 股」，除权后股价 9.50 -> 折算每股 0.50 / 9.50 ≈ 5.2632%
    mixed_yields = compute_ttm_dividend_yield_series(
        [(date(2025, 6, 1), Decimal("9.50"))],
        cash_events=[(date(2025, 6, 1), Decimal("1.00"))],
        split_events=[(date(2025, 6, 1), Decimal("2.0"))],
    )
    assert mixed_yields[date(2025, 6, 1)] == Decimal("0.052632")
