"""大盘、K线/分时、手动同步运维、买卖记录三层校验与 OpenAPI 契约测试。"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from app.core.resilience import UpstreamError, breaker_registry
from app.modules.assets.models import Asset, SyncState
from app.modules.market.models import DailyQuote
from app.plugins.providers import intraday_cache
from tests.asgi_helper import asgi_request
from tests.db_helper import build_test_app_with_db, create_sqlite_test_session


def _seed_market_data(db) -> None:
    idx = Asset(
        asset_id="000001.SSE",
        market="CN",
        exchange="SSE",
        symbol="000001",
        name="上证指数",
        asset_type="INDEX",
        is_active=True,
    )
    stk = Asset(
        asset_id="600519.SSE",
        market="CN",
        exchange="SSE",
        symbol="600519",
        name="贵州茅台",
        asset_type="STOCK",
        is_active=True,
    )
    db.add_all([idx, stk])

    db.add(
        DailyQuote(
            asset_id="000001.SSE",
            trade_date=date(2026, 3, 4),
            open=Decimal("3300.00"),
            high=Decimal("3350.00"),
            low=Decimal("3290.00"),
            close=Decimal("3340.00"),
            prev_close=Decimal("3300.00"),
            change_pct=Decimal("0.0121"),
            volume=Decimal("500000"),
            amount=Decimal("450000000000"),
            adj_factor=Decimal("1.000000"),
        )
    )
    kline_rows = [
        (
            date(2026, 3, 2),
            Decimal("20.00"),
            Decimal("21.00"),
            Decimal("19.50"),
            Decimal("20.00"),
            Decimal("1.0"),
        ),
        (
            date(2026, 3, 3),
            Decimal("20.00"),
            Decimal("20.40"),
            Decimal("19.80"),
            Decimal("20.00"),
            Decimal("1.0"),
        ),
        (
            date(2026, 3, 4),
            Decimal("10.00"),
            Decimal("10.50"),
            Decimal("9.90"),
            Decimal("10.50"),
            Decimal("2.0"),
        ),
    ]
    for dt, o, h, low_px, c, fac in kline_rows:
        db.add(
            DailyQuote(
                asset_id="600519.SSE",
                trade_date=dt,
                open=o,
                high=h,
                low=low_px,
                close=c,
                prev_close=o,
                change_pct=Decimal("0.0200"),
                volume=Decimal("10000"),
                amount=Decimal("200000"),
                adj_factor=fac,
                pe_ttm=Decimal("16.50"),
                total_market_cap=Decimal("2000000000000"),
            )
        )
    db.commit()


def test_market_overview_kline_and_intraday_endpoints() -> None:
    """校验大盘概览、全局锚定 K 线前复权与周线重采样、分时周期约束与 VWAP。"""
    db = create_sqlite_test_session()
    intraday_cache.clear()
    try:
        _seed_market_data(db)
        intraday_cache.set(
            "000001.SSE:INDEX",
            [
                {
                    "timestamp": "2026-03-04 09:30:00",
                    "price": Decimal("3310.00"),
                    "avg_price": None,
                },
                {
                    "timestamp": "2026-03-04 09:31:00",
                    "price": Decimal("3340.00"),
                    "avg_price": None,
                },
            ],
        )
        intraday_cache.set(
            "600519.SSE:STOCK",
            [
                {
                    "timestamp": "2026-03-04 09:30:00",
                    "price": Decimal("10.00"),
                    "avg_price": Decimal("10.0000"),
                    "volume": Decimal("100"),
                    "amount": Decimal("1000"),
                },
                {
                    "timestamp": "2026-03-04 09:31:00",
                    "price": Decimal("10.40"),
                    "avg_price": Decimal("10.2000"),
                    "volume": Decimal("100"),
                    "amount": Decimal("1040"),
                },
            ],
        )
        app = build_test_app_with_db(db)

        ov = asgi_request(app, "GET", "/api/v1/market/overview")
        assert ov.status_code == 200
        ov_json = ov.json()
        assert ov_json["breadth"]["up_count"] == 1
        assert ov_json["indices"][0]["sparkline"] == ["3310.00", "3340.00"]

        kline_qfq_1w = asgi_request(
            app,
            "GET",
            "/api/v1/market/assets/600519.SSE/kline?period=1W&adjust=qfq&end_date=2026-03-03",
        )
        assert kline_qfq_1w.status_code == 200
        # 即便切片止于 2026-03-03，仍须使用全局最新 2026-03-04 因子(2.0) 锚定
        assert kline_qfq_1w.json()["bars"][0]["close"] == "10.0000"

        kline_1d_val = asgi_request(
            app,
            "GET",
            "/api/v1/market/assets/600519.SSE/kline?period=1D&include_valuation=true",
        )
        assert kline_1d_val.status_code == 200
        assert kline_1d_val.json()["bars"][-1]["pe_ttm"] == "16.5000"

        intra_stock = asgi_request(
            app, "GET", "/api/v1/market/assets/600519.SSE/intraday?range=1D&period=1"
        )
        assert intra_stock.status_code == 200
        assert intra_stock.json()["bars"][1]["avg_price"] == "10.2000"

        intra_5d_bad = asgi_request(
            app, "GET", "/api/v1/market/assets/600519.SSE/intraday?range=5D&period=5"
        )
        assert intra_5d_bad.status_code == 422
        assert intra_5d_bad.json()["error_code"] == "INVALID_FILTER_OP"
    finally:
        intraday_cache.clear()
        db.close()


def test_sync_ops_and_trade_records_three_layer_validation() -> None:
    """验证同步 L2 退避跳过与 force 覆盖、熔断重置、买卖记录三层未复权价格校验与全路由契约。"""
    db = create_sqlite_test_session()
    try:
        _seed_market_data(db)
        db.add(
            SyncState(
                target_key="600519.SSE",
                data_type="DAILY_QUOTE",
                provider="akshare",
                status="FAILED",
                retry_count=1,
                last_attempt_at=datetime.now(UTC) - timedelta(seconds=30),
                error_message="timeout",
            )
        )
        db.commit()
        app = build_test_app_with_db(db)

        skipped = asgi_request(
            app,
            "POST",
            "/api/v1/sync/trigger",
            json_body={"scope": "ASSET", "target_id": "600519.SSE", "force": False},
        )
        assert skipped.status_code == 202
        assert skipped.json()["skipped_cooldown_count"] == 1
        assert skipped.json()["queued_count"] == 0

        forced = asgi_request(
            app,
            "POST",
            "/api/v1/sync/trigger",
            json_body={"scope": "ASSET", "target_id": "600519.SSE", "force": True},
        )
        assert forced.status_code == 202
        assert forced.json()["queued_count"] == 1

        try:
            breaker_registry.execute(
                "sina",
                lambda: (_ for _ in ()).throw(UpstreamError("RATE_LIMITED", "sina", "429")),
            )
        except UpstreamError:
            pass
        status_resp = asgi_request(app, "GET", "/api/v1/sync/status")
        assert status_resp.status_code == 200
        sina_state = next(b for b in status_resp.json()["breakers"] if b["domain"] == "sina")
        assert sina_state["state"] == "OPEN"

        reset_resp = asgi_request(app, "POST", "/api/v1/sync/breakers/sina/reset")
        assert reset_resp.status_code == 200
        assert reset_resp.json()["state"] == "CLOSED"

        bad_domain = asgi_request(app, "POST", "/api/v1/sync/breakers/nope/reset")
        assert bad_domain.status_code == 404
        assert bad_domain.json()["error_code"] == "BREAKER_DOMAIN_NOT_FOUND"

        future_day = (date.today() + timedelta(days=3)).isoformat()
        err_future = asgi_request(
            app,
            "POST",
            "/api/v1/assets/600519.SSE/trades",
            json_body={"side": "BUY", "trade_date": future_day, "price": "10.00"},
        )
        assert err_future.status_code == 422
        assert err_future.json()["error_code"] == "TRADE_DATE_IN_FUTURE"

        # 2026-03-04 当日未复权 [low=9.90, high=10.50]
        err_extreme = asgi_request(
            app,
            "POST",
            "/api/v1/assets/600519.SSE/trades",
            json_body={
                "side": "BUY",
                "trade_date": "2026-03-04",
                "price": "25.00",
                "confirm_out_of_range": True,
            },
        )
        assert err_extreme.status_code == 422
        assert err_extreme.json()["error_code"] == "PRICE_EXTREME_OUTLIER"

        err_range = asgi_request(
            app,
            "POST",
            "/api/v1/assets/600519.SSE/trades",
            json_body={"side": "BUY", "trade_date": "2026-03-04", "price": "11.00"},
        )
        assert err_range.status_code == 422
        assert err_range.json()["error_code"] == "PRICE_OUT_OF_DAILY_RANGE"
        assert err_range.json()["detail"]["low"] == "9.9000"

        ok_confirmed = asgi_request(
            app,
            "POST",
            "/api/v1/assets/600519.SSE/trades",
            json_body={
                "side": "BUY",
                "trade_date": "2026-03-04",
                "price": "11.00",
                "quantity": "100",
                "fee": "5.00",
                "note": "盘前集合竞价成交",
                "confirm_out_of_range": True,
            },
        )
        assert ok_confirmed.status_code == 201
        trade_id = ok_confirmed.json()["id"]

        listed = asgi_request(app, "GET", "/api/v1/assets/600519.SSE/trades")
        assert listed.status_code == 200
        assert listed.json()["summary"]["buy_count"] == 1

        patched = asgi_request(
            app,
            "PATCH",
            f"/api/v1/trades/{trade_id}",
            json_body={"price": "10.20", "note": None, "fee": None},
        )
        assert patched.status_code == 200
        assert patched.json()["price"] == "10.2000"
        assert patched.json()["note"] is None
        assert patched.json()["fee"] is None

        deleted = asgi_request(app, "DELETE", f"/api/v1/trades/{trade_id}")
        assert deleted.status_code == 204
        missing = asgi_request(app, "DELETE", f"/api/v1/trades/{trade_id}")
        assert missing.status_code == 404
        assert missing.json()["error_code"] == "TRADE_RECORD_NOT_FOUND"

        openapi_paths = set(app.openapi()["paths"].keys())
        expected_paths = {
            "/api/v1/health",
            "/api/v1/assets/search",
            "/api/v1/assets/{asset_id}",
            "/api/v1/market/overview",
            "/api/v1/market/assets/{asset_id}/kline",
            "/api/v1/market/assets/{asset_id}/intraday",
            "/api/v1/watchlists",
            "/api/v1/watchlists/reorder",
            "/api/v1/watchlists/{watchlist_id}",
            "/api/v1/watchlists/{watchlist_id}/items",
            "/api/v1/watchlists/{watchlist_id}/items/reorder",
            "/api/v1/watchlists/{watchlist_id}/items/{asset_id}",
            "/api/v1/assets/{asset_id}/meta",
            "/api/v1/metrics/catalog",
            "/api/v1/watchlist/query",
            "/api/v1/sync/trigger",
            "/api/v1/sync/status",
            "/api/v1/sync/breakers/{domain}/reset",
            "/api/v1/assets/{asset_id}/trades",
            "/api/v1/trades/{trade_id}",
        }
        assert expected_paths <= openapi_paths
    finally:
        breaker_registry.reset_domain("sina")
        db.close()
