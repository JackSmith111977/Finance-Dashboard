"""财报 REST API、保护性分表 UPSERT 与财报季冷却判定离线集成测试。"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from app.modules.assets.models import Asset, SyncState
from app.modules.financials.sync_service import (
    FINANCIAL_DATA_TYPE,
    evaluate_financial_sync_need,
    recompute_asset_financial_metrics,
    upsert_financial_statements_protective,
)
from app.plugins.providers.financial_provider import FinancialStatementPayload
from tests.asgi_helper import asgi_request
from tests.db_helper import build_test_app_with_db, create_sqlite_test_session


def _seed_stock_and_etf(db) -> tuple[Asset, Asset]:
    stock = Asset(
        asset_id="600519.SSE",
        market="CN",
        exchange="SSE",
        symbol="600519",
        name="贵州茅台",
        pinyin="GZMT",
        asset_type="STOCK",
        report_template="NONE",
        industry_name="白酒",
        is_active=True,
    )
    etf = Asset(
        asset_id="510300.SSE",
        market="CN",
        exchange="SSE",
        symbol="510300",
        name="沪深300ETF",
        pinyin="HS300ETF",
        asset_type="ETF",
        is_active=True,
    )
    db.add_all([stock, etf])
    db.commit()
    return stock, etf


def test_protective_upsert_preserves_subtables_and_completes_announce_date() -> None:
    db = create_sqlite_test_session()
    try:
        stock, _ = _seed_stock_and_etf(db)

        # 1. 降级阶段：仅 sina 利润表+资产负债表写入，无 announce_date
        p_fallback = FinancialStatementPayload(
            report_date=date(2025, 12, 31),
            report_type="FY",
            announce_date=None,
            report_template="GENERAL",
            bs_items={
                "total_assets": "3000",
                "total_liabilities": "600",
                "parent_equity": "2300",
                "total_equity": "2400",
                "cash_and_equivalents": "1500",
            },
            is_items={
                "total_operating_revenue": "1800",
                "operating_cost": "150",
                "parent_net_profit": "850",
                "deducted_net_profit": "848",
                "net_profit": "880",
            },
            cf_items=None,
            source_meta={"bs": "sina", "is": "sina", "announce_complete": False},
        )
        upsert_financial_statements_protective(db, stock, [p_fallback])
        db.commit()

        assert stock.report_template == "GENERAL"

        # 2. 主源恢复：仅补回现金流与 announce_date，绝不抹除既有 bs_items/is_items
        p_recover = FinancialStatementPayload(
            report_date=date(2025, 12, 31),
            report_type="FY",
            announce_date=date(2026, 3, 28),
            report_template="GENERAL",
            bs_items=None,
            is_items=None,
            cf_items={"operating_cash_flow": "920", "capex": "40", "sales_cash_received": "1900"},
            source_meta={"cf": "em_f10"},
        )
        upsert_financial_statements_protective(db, stock, [p_recover])
        recompute_asset_financial_metrics(db, stock.asset_id)
        db.commit()

        app = build_test_app_with_db(db)
        resp = asgi_request(
            app,
            "GET",
            "/api/v1/assets/600519.SSE/financials/summary?period_scope=FY",
        )
        assert resp.status_code == 200
        summary = resp.json()
        assert summary["announce_date"] == "2026-03-28"
        assert summary["health_dimensions"] is not None
        assert summary["balance_structure"] is not None
        assert summary["sankey"] is not None
        assert summary["headline_metrics"]["operating_cash_flow"] == "920.0000"
        assert summary["headline_metrics"]["revenue"] == "1800.0000"
    finally:
        db.close()


def test_financial_api_endpoints_and_error_guards() -> None:
    db = create_sqlite_test_session()
    try:
        stock, _ = _seed_stock_and_etf(db)
        payloads = [
            FinancialStatementPayload(
                report_date=date(2024, 12, 31),
                report_type="FY",
                announce_date=date(2025, 3, 29),
                report_template="GENERAL",
                bs_items={
                    "total_assets": "2600",
                    "total_liabilities": "500",
                    "parent_equity": "2000",
                    "total_equity": "2100",
                    "cash_and_equivalents": "1200",
                },
                is_items={
                    "total_operating_revenue": "1500",
                    "operating_cost": "130",
                    "parent_net_profit": "720",
                    "deducted_net_profit": "715",
                    "net_profit": "750",
                },
                cf_items={"operating_cash_flow": "790", "capex": "35"},
                source_meta={"bs": "em_f10", "is": "em_f10", "cf": "em_f10", "full_history": False},
            ),
            FinancialStatementPayload(
                report_date=date(2025, 3, 31),
                report_type="Q1",
                announce_date=date(2025, 4, 28),
                report_template="GENERAL",
                bs_items={
                    "total_assets": "2700",
                    "total_liabilities": "520",
                    "parent_equity": "2080",
                    "total_equity": "2180",
                    "cash_and_equivalents": "1280",
                },
                is_items={
                    "total_operating_revenue": "420",
                    "operating_cost": "36",
                    "parent_net_profit": "210",
                    "deducted_net_profit": "208",
                    "net_profit": "218",
                },
                cf_items={"operating_cash_flow": "230", "capex": "10"},
                source_meta={"bs": "em_f10", "is": "em_f10", "cf": "em_f10", "full_history": False},
            ),
            FinancialStatementPayload(
                report_date=date(2025, 6, 30),
                report_type="H1",
                announce_date=date(2025, 8, 12),
                report_template="GENERAL",
                bs_items={
                    "total_assets": "2800",
                    "total_liabilities": "540",
                    "parent_equity": "2160",
                    "total_equity": "2260",
                    "cash_and_equivalents": "1350",
                },
                is_items={
                    "total_operating_revenue": "860",
                    "operating_cost": "74",
                    "parent_net_profit": "430",
                    "deducted_net_profit": "426",
                    "net_profit": "445",
                },
                cf_items={"operating_cash_flow": "470", "capex": "20"},
                source_meta={"bs": "em_f10", "is": "em_f10", "cf": "em_f10", "full_history": False},
            ),
        ]
        upsert_financial_statements_protective(db, stock, payloads)
        recompute_asset_financial_metrics(db, stock.asset_id)
        db.commit()

        app = build_test_app_with_db(db)

        # 1. 时序接口携带完整双环与桑基供历史年份零请求联动
        resp_metrics = asgi_request(
            app,
            "GET",
            "/api/v1/assets/600519.SSE/financials/metrics?period_scope=SINGLE_Q",
        )
        assert resp_metrics.status_code == 200
        metrics_resp = resp_metrics.json()
        assert len(metrics_resp["items"]) == 3
        h1_point = metrics_resp["items"][-1]
        assert h1_point["revenue"] == "440.0000"  # 860 - 420
        assert h1_point["balance_structure"] is not None
        assert h1_point["sankey"] is not None
        assert Decimal(h1_point["balance_structure"]["total_assets"]) == Decimal("2800.0000")

        # 2. 原始三表接口支持单季视图与全历史标记
        resp_stmt = asgi_request(
            app,
            "GET",
            "/api/v1/assets/600519.SSE/financials/statements?statement_type=INCOME_STATEMENT&view=SINGLE_Q",
        )
        assert resp_stmt.status_code == 200
        stmt_resp = resp_stmt.json()
        assert stmt_resp["has_more_history"] is True
        rev_row = next(r for r in stmt_resp["rows"] if r["key"] == "total_operating_revenue")
        assert rev_row["values"]["2025-06-30"] == "440.0000"

        # 3. sync recompute_only 返回 202 READY
        resp_sync = asgi_request(
            app,
            "POST",
            "/api/v1/assets/600519.SSE/financials/sync",
            json_body={"mode": "recompute_only"},
        )
        assert resp_sync.status_code == 202
        sync_resp = resp_sync.json()
        assert sync_resp["sync_status"] == "READY"

        # 4. ETF 查个股财报返回 400 FINANCIALS_NOT_APPLICABLE；未知标的 404
        resp_etf = asgi_request(app, "GET", "/api/v1/assets/510300.SSE/financials/summary")
        assert resp_etf.status_code == 400
        assert resp_etf.json()["error_code"] == "FINANCIALS_NOT_APPLICABLE"

        resp_404 = asgi_request(app, "GET", "/api/v1/assets/999999.SSE/financials/summary")
        assert resp_404.status_code == 404
        assert resp_404.json()["error_code"] == "ASSET_NOT_FOUND"
    finally:
        db.close()


def test_financial_sync_cooldown_and_zombie_recovery() -> None:
    off_season_now = datetime(2026, 6, 15, 10, 0, tzinfo=UTC)
    disclosure_now = datetime(2026, 4, 15, 10, 0, tzinfo=UTC)

    # 1. 非财报披露窗（6月），3 天前刚成功同步 -> 零请求直返 UP_TO_DATE
    state_ok = SyncState(
        target_key="600519.SSE",
        data_type=FINANCIAL_DATA_TYPE,
        provider="akshare",
        status="SUCCESS",
        last_success_at=off_season_now - timedelta(days=3),
    )
    assert (
        evaluate_financial_sync_need(
            "600519.SSE",
            has_local_statements=True,
            state=state_ok,
            now=off_season_now,
        )
        == "UP_TO_DATE"
    )

    # 2. 财报披露窗（4月），距离上次检查已超 25 小时 -> 放行增量复检
    state_old = SyncState(
        target_key="600519.SSE",
        data_type=FINANCIAL_DATA_TYPE,
        provider="akshare",
        status="SUCCESS",
        last_success_at=disclosure_now - timedelta(hours=25),
    )
    assert (
        evaluate_financial_sync_need(
            "600519.SSE",
            has_local_statements=True,
            state=state_old,
            now=disclosure_now,
        )
        == "SHOULD_SYNC"
    )

    # 3. 僵尸 RUNNING 超过 180 秒 -> 自动自愈为 SHOULD_SYNC
    zombie = SyncState(
        target_key="600519.SSE",
        data_type=FINANCIAL_DATA_TYPE,
        provider="akshare",
        status="RUNNING",
        last_attempt_at=disclosure_now - timedelta(seconds=200),
    )
    assert (
        evaluate_financial_sync_need(
            "600519.SSE",
            has_local_statements=False,
            state=zombie,
            now=disclosure_now,
        )
        == "SHOULD_SYNC"
    )
