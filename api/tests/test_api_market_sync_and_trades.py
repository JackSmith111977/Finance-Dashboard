"""大盘、K线/分时、手动同步运维、买卖记录三层校验与 OpenAPI 契约测试。"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from urllib.parse import quote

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
            "/api/v1/sync/logs",
            "/api/v1/sync/breakers/{domain}/reset",
            "/api/v1/assets/{asset_id}/trades",
            "/api/v1/trades/{trade_id}",
        }
        assert expected_paths <= openapi_paths
    finally:
        breaker_registry.reset_domain("sina")
        db.close()


def test_sync_status_tasks_and_logs_viewer_endpoints(tmp_path, monkeypatch) -> None:
    """校验数据中心增强契约：进行中/失败冷却/最近完成/调度任务，以及日志降噪与关键字检索。"""
    import json

    from app.core.config import settings

    db = create_sqlite_test_session()
    try:
        _seed_market_data(db)
        now = datetime.now(UTC)
        db.add_all(
            [
                SyncState(
                    target_key="600519.SSE",
                    data_type="DAILY_QUOTE",
                    provider="akshare",
                    status="RUNNING",
                    retry_count=0,
                    last_attempt_at=now - timedelta(seconds=12),
                ),
                SyncState(
                    target_key="000001.SSE",
                    data_type="DAILY_QUOTE",
                    provider="akshare",
                    status="SUCCESS",
                    retry_count=0,
                    watermark_date=date(2026, 3, 4),
                    last_attempt_at=now - timedelta(minutes=2),
                    last_success_at=now - timedelta(minutes=2),
                ),
                SyncState(
                    target_key="CN_ALL",
                    data_type="ASSET_LIST",
                    provider="akshare",
                    status="FAILED",
                    retry_count=1,
                    last_attempt_at=now - timedelta(seconds=20),
                    error_message="upstream 429",
                ),
            ]
        )
        db.commit()

        log_dir = tmp_path / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        entries = [
            {
                "ts": "2026-12-10T10:00:01Z",
                "level": "INFO",
                "event": "http.request",
                "trace_id": "req_noise",
                "logger": "app.http",
                "msg": "GET /api/v1/health -> 200 (2ms)",
                "fields": {"status_code": 200},
            },
            {
                "ts": "2026-12-10T10:00:02Z",
                "level": "INFO",
                "event": "sync.job.finish",
                "trace_id": "req_sync1",
                "logger": "app.sync.executor",
                "msg": "完成关注池批量同步",
                "fields": {"scope": "WATCHED_POOL", "synced_assets": 3},
            },
            {
                "ts": "2026-12-10T10:00:03Z",
                "level": "WARNING",
                "event": "sync.asset.failed",
                "trace_id": "req_fail1",
                "logger": "app.sync.executor",
                "msg": "标的日线同步失败: 600036.SSE",
                "fields": {"asset_id": "600036.SSE", "retry_count": 1},
            },
        ]
        (log_dir / "app.jsonl").write_text(
            "\n".join(json.dumps(e, ensure_ascii=False) for e in entries) + "\n",
            encoding="utf-8",
        )
        (log_dir / "error.jsonl").write_text(
            json.dumps(entries[2], ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        monkeypatch.setattr(settings, "log_dir", log_dir)

        app = build_test_app_with_db(db)

        status_resp = asgi_request(app, "GET", "/api/v1/sync/status")
        assert status_resp.status_code == 200
        st = status_resp.json()
        assert len(st["running_jobs"]) == 1
        assert st["running_jobs"][0]["asset_name"] == "贵州茅台"
        assert st["running_jobs"][0]["status"] == "RUNNING"
        assert st["running_jobs"][0]["elapsed_sec"] >= 11

        assert len(st["recent_failures"]) == 1
        assert st["recent_failures"][0]["asset_name"] == "全市场标的清单"
        assert st["recent_failures"][0]["cooldown_remaining_sec"] > 0

        assert len(st["recent_completed"]) == 1
        assert st["recent_completed"][0]["target_key"] == "000001.SSE"
        assert st["recent_completed"][0]["asset_name"] == "上证指数"
        assert isinstance(st["scheduled_jobs"], list)

        # 默认屏蔽常规 http.request，按时间倒序仅返回 sync.*
        logs_default = asgi_request(app, "GET", "/api/v1/sync/logs")
        assert logs_default.status_code == 200
        items_default = logs_default.json()["items"]
        assert [i["event"] for i in items_default] == ["sync.asset.failed", "sync.job.finish"]

        # 开启常规 HTTP 日志并用 trace_id 精准搜索
        logs_trace = asgi_request(
            app,
            "GET",
            "/api/v1/sync/logs?exclude_routine_http=false&q=req_noise",
        )
        assert logs_trace.status_code == 200
        assert [i["event"] for i in logs_trace.json()["items"]] == ["http.request"]

        # 读取 error 流并按关键字筛选
        logs_err = asgi_request(app, "GET", "/api/v1/sync/logs?stream=error&q=600036.SSE")
        assert logs_err.status_code == 200
        assert len(logs_err.json()["items"]) == 1
        assert logs_err.json()["items"][0]["fields"]["asset_id"] == "600036.SSE"
    finally:
        db.close()


def test_kline_lru_cache_hit_and_fingerprint_invalidation(monkeypatch) -> None:
    """相同数据指纹下重复查询 K 线直接命中 LRU；新日线写入导致指纹变更后自动失效刷新。"""
    from app.modules.market import service as market_service

    market_service.clear_kline_cache()
    db = create_sqlite_test_session()
    try:
        _seed_market_data(db)
        app = build_test_app_with_db(db)

        first = asgi_request(
            app, "GET", "/api/v1/market/assets/600519.SSE/kline?period=1D&adjust=qfq"
        )
        assert first.status_code == 200
        assert len(first.json()["bars"]) == 3

        # 验证二次查询命中 LRU（不再执行复权计算函数）
        monkeypatch.setattr(
            market_service,
            "adjust_daily_quotes",
            lambda *_args, **_kwargs: (_ for _ in ()).throw(AssertionError("should hit LRU cache")),
        )
        second = asgi_request(
            app, "GET", "/api/v1/market/assets/600519.SSE/kline?period=1D&adjust=qfq"
        )
        assert second.status_code == 200
        assert len(second.json()["bars"]) == 3

        # 写入一条新交易日数据并恢复 adjust_daily_quotes：指纹改变后必须穿透缓存重新计算
        monkeypatch.undo()
        db.add(
            DailyQuote(
                asset_id="600519.SSE",
                trade_date=date(2026, 3, 5),
                open=Decimal("21.00"),
                high=Decimal("22.00"),
                low=Decimal("20.50"),
                close=Decimal("21.50"),
                prev_close=Decimal("20.00"),
                change_pct=Decimal("0.0750"),
                volume=Decimal("10000"),
                amount=Decimal("215000"),
                adj_factor=Decimal("2.000000"),
            )
        )
        db.commit()

        third = asgi_request(
            app, "GET", "/api/v1/market/assets/600519.SSE/kline?period=1D&adjust=qfq"
        )
        assert third.status_code == 200
        assert len(third.json()["bars"]) == 4
    finally:
        market_service.clear_kline_cache()
        db.close()


def test_market_overview_snapshot_and_watchlist_missing_change_pct_fallback() -> None:
    """校验大盘快照、指数昨收推导及自选缺失 change_pct 时的动态推导与排序。"""
    from app.modules.watchlist.models import Watchlist, WatchlistItem
    from app.plugins.providers import MARKET_OVERVIEW_CACHE_KEY

    db = create_sqlite_test_session()
    intraday_cache.clear()
    try:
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
            asset_id="600036.SSE",
            market="CN",
            exchange="SSE",
            symbol="600036",
            name="招商银行",
            asset_type="STOCK",
            is_active=True,
        )
        db.add_all([idx, stk])
        db.add_all(
            [
                DailyQuote(
                    asset_id="000001.SSE",
                    trade_date=date(2026, 12, 9),
                    open=Decimal("3630.00"),
                    high=Decimal("3640.00"),
                    low=Decimal("3620.00"),
                    close=Decimal("3635.07"),
                    adj_factor=Decimal("1.000000"),
                ),
                DailyQuote(
                    asset_id="000001.SSE",
                    trade_date=date(2026, 12, 10),
                    open=Decimal("3646.83"),
                    high=Decimal("3679.27"),
                    low=Decimal("3628.20"),
                    close=Decimal("3652.71"),
                    prev_close=None,
                    change_pct=None,
                    adj_factor=Decimal("1.000000"),
                ),
                DailyQuote(
                    asset_id="600036.SSE",
                    trade_date=date(2026, 12, 9),
                    open=Decimal("40.00"),
                    high=Decimal("40.50"),
                    low=Decimal("39.80"),
                    close=Decimal("40.00"),
                    adj_factor=Decimal("1.000000"),
                ),
                DailyQuote(
                    asset_id="600036.SSE",
                    trade_date=date(2026, 12, 10),
                    open=Decimal("40.20"),
                    high=Decimal("41.40"),
                    low=Decimal("40.10"),
                    close=Decimal("41.20"),
                    prev_close=None,
                    change_pct=None,
                    amount=Decimal("2500000000"),
                    adj_factor=Decimal("1.000000"),
                ),
            ]
        )
        wl = Watchlist(user_id="default", name="默认自选", is_default=True, sort_order=0)
        db.add(wl)
        db.flush()
        db.add(WatchlistItem(user_id="default", watchlist_id=wl.id, asset_id="600036.SSE"))
        db.commit()

        intraday_cache.set(
            MARKET_OVERVIEW_CACHE_KEY,
            [
                {
                    "up_count": 4362,
                    "flat_count": 113,
                    "down_count": 747,
                    "total_amount": Decimal("1667275900000.0000"),
                    "as_of_date": "2026-12-10",
                }
            ],
        )

        app = build_test_app_with_db(db)

        ov = asgi_request(app, "GET", "/api/v1/market/overview")
        assert ov.status_code == 200
        ov_data = ov.json()
        assert ov_data["breadth"] == {
            "up_count": 4362,
            "flat_count": 113,
            "down_count": 747,
            "limit_up_count": 0,
            "limit_down_count": 0,
            "activity_pct": None,
        }
        assert Decimal(ov_data["total_amount"]) == Decimal("1667275900000.0000")
        assert ov_data["indices"][0]["quote"]["prev_close"] == "3635.0700"
        assert ov_data["indices"][0]["quote"]["change_pct"] == "0.004853"

        wq = asgi_request(
            app,
            "POST",
            "/api/v1/watchlist/query",
            json_body={"watchlist_id": wl.id, "sort_by": "change_pct", "sort_order": "desc"},
        )
        assert wq.status_code == 200
        items = wq.json()["items"]
        assert len(items) == 1
        assert items[0]["quote"]["prev_close"] == "40.0000"
        assert items[0]["quote"]["change_pct"] == "0.030000"
    finally:
        intraday_cache.clear()
        db.close()


def test_virtual_today_fusion_across_overview_watchlist_detail_and_kline() -> None:
    """校验新交易日日线未出时，大盘/自选/详情/K线均自动融合内存分时虚拟当日行且不落库。"""
    from sqlalchemy import func, select

    from app.modules.market import service as market_service
    from app.modules.watchlist.models import Watchlist, WatchlistItem
    from app.plugins.providers import MARKET_OVERVIEW_CACHE_KEY

    market_service.clear_kline_cache()
    db = create_sqlite_test_session()
    intraday_cache.clear()
    try:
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
            asset_id="600036.SSE",
            market="CN",
            exchange="SSE",
            symbol="600036",
            name="招商银行",
            asset_type="STOCK",
            is_active=True,
        )
        db.add_all([idx, stk])
        db.add_all(
            [
                DailyQuote(
                    asset_id="000001.SSE",
                    trade_date=date(2026, 12, 10),
                    open=Decimal("3640.00"),
                    high=Decimal("3660.00"),
                    low=Decimal("3630.00"),
                    close=Decimal("3650.00"),
                    prev_close=Decimal("3630.00"),
                    change_pct=Decimal("0.005510"),
                    adj_factor=Decimal("1.000000"),
                ),
                DailyQuote(
                    asset_id="600036.SSE",
                    trade_date=date(2026, 12, 10),
                    open=Decimal("42.00"),
                    high=Decimal("42.60"),
                    low=Decimal("41.80"),
                    close=Decimal("42.50"),
                    prev_close=Decimal("42.00"),
                    change_pct=Decimal("0.011905"),
                    pe_ttm=Decimal("6.5000"),
                    adj_factor=Decimal("1.000000"),
                ),
            ]
        )
        wl = Watchlist(user_id="default", name="默认自选", is_default=True, sort_order=0)
        db.add(wl)
        db.flush()
        db.add(WatchlistItem(user_id="default", watchlist_id=wl.id, asset_id="600036.SSE"))
        db.commit()

        # 缓存含昨日与今日两日分时：须自动合成 2026-12-11 虚拟行，且 sparkline 仅返回今日点位
        intraday_cache.set(
            "000001.SSE:INDEX",
            [
                {"timestamp": "2026-12-10 15:00:00", "price": Decimal("3650.00")},
                {
                    "timestamp": "2026-12-11 09:30:00",
                    "open": Decimal("3652.00"),
                    "high": Decimal("3655.00"),
                    "low": Decimal("3648.00"),
                    "price": Decimal("3654.00"),
                },
                {
                    "timestamp": "2026-12-11 15:00:00",
                    "open": Decimal("3680.00"),
                    "high": Decimal("3690.00"),
                    "low": Decimal("3675.00"),
                    "price": Decimal("3686.50"),
                },
            ],
        )
        intraday_cache.set(
            "600036.SSE:STOCK",
            [
                {"timestamp": "2026-12-10 15:00:00", "price": Decimal("42.50")},
                {
                    "timestamp": "2026-12-11 09:30:00",
                    "open": Decimal("42.60"),
                    "high": Decimal("43.10"),
                    "low": Decimal("42.40"),
                    "price": Decimal("43.00"),
                    "volume": Decimal("1000"),
                    "amount": Decimal("42800"),
                },
                {
                    "timestamp": "2026-12-11 15:00:00",
                    "open": Decimal("43.20"),
                    "high": Decimal("43.50"),
                    "low": Decimal("43.15"),
                    "price": Decimal("43.35"),
                    "volume": Decimal("2000"),
                    "amount": Decimal("86600"),
                },
            ],
        )
        intraday_cache.set(
            MARKET_OVERVIEW_CACHE_KEY,
            [
                {
                    "up_count": 2837,
                    "flat_count": 163,
                    "down_count": 2220,
                    "total_amount": Decimal("1307686043648.0000"),
                    "as_of_date": "2026-12-11",
                }
            ],
        )

        app = build_test_app_with_db(db)

        ov = asgi_request(app, "GET", "/api/v1/market/overview")
        assert ov.status_code == 200
        ov_data = ov.json()
        assert ov_data["freshness"]["source_mode"] == "INTRADAY_CACHE"
        assert ov_data["freshness"]["as_of"] == "2026-12-11"
        assert ov_data["freshness"]["as_of_time"] is not None
        assert ov_data["indices"][0]["quote"]["trade_date"] == "2026-12-11"
        assert ov_data["indices"][0]["quote"]["prev_close"] == "3650.0000"
        assert ov_data["indices"][0]["quote"]["change_pct"] == "0.010000"
        assert ov_data["indices"][0]["sparkline"] == ["3654.00", "3686.50"]

        wq = asgi_request(
            app,
            "POST",
            "/api/v1/watchlist/query",
            json_body={"watchlist_id": wl.id, "include_intraday": True},
        )
        assert wq.status_code == 200
        wq_data = wq.json()
        assert wq_data["freshness"]["source_mode"] == "INTRADAY_CACHE"
        assert wq_data["freshness"]["as_of"] == "2026-12-11"
        row = wq_data["items"][0]
        assert row["quote"]["trade_date"] == "2026-12-11"
        assert row["quote"]["close"] == "43.3500"
        assert row["quote"]["prev_close"] == "42.5000"
        assert row["quote"]["change_pct"] == "0.020000"
        assert row["sparkline"] == ["43.00", "43.35"]

        detail = asgi_request(app, "GET", "/api/v1/assets/600036.SSE")
        assert detail.status_code == 200
        d_data = detail.json()
        assert d_data["freshness"]["source_mode"] == "INTRADAY_CACHE"
        assert d_data["freshness"]["as_of"] == "2026-12-11"
        assert d_data["latest_quote"]["trade_date"] == "2026-12-11"
        assert d_data["latest_quote"]["open"] == "42.6000"
        assert d_data["latest_quote"]["high"] == "43.5000"
        assert d_data["latest_quote"]["low"] == "42.4000"
        assert d_data["latest_quote"]["close"] == "43.3500"

        kline = asgi_request(
            app,
            "GET",
            "/api/v1/market/assets/600036.SSE/kline?period=1D&include_intraday=true",
        )
        assert kline.status_code == 200
        k_data = kline.json()
        assert k_data["freshness"]["source_mode"] == "INTRADAY_CACHE"
        assert k_data["freshness"]["as_of"] == "2026-12-11"
        assert len(k_data["bars"]) == 2
        assert k_data["bars"][-1]["trade_date"] == "2026-12-11"
        assert k_data["bars"][-1]["open"] == "42.6000"
        assert k_data["bars"][-1]["high"] == "43.5000"
        assert k_data["bars"][-1]["low"] == "42.4000"
        assert k_data["bars"][-1]["close"] == "43.3500"
        assert k_data["bars"][-1]["change_pct"] == "0.020000"

        kline_eod = asgi_request(
            app,
            "GET",
            "/api/v1/market/assets/600036.SSE/kline?period=1D&include_intraday=false",
        )
        assert kline_eod.status_code == 200
        assert len(kline_eod.json()["bars"]) == 1

        # 虚拟行绝不落库污染 daily_quotes
        total_db_rows = db.scalar(select(func.count()).select_from(DailyQuote))
        assert total_db_rows == 2
    finally:
        market_service.clear_kline_cache()
        intraday_cache.clear()
        db.close()


def test_batch_spot_cache_provides_today_prices_without_intraday_bars() -> None:
    """分时未预热但 SPOT 批量快照已命中时，大盘与自选须立即返回今日现价与涨跌幅。"""
    from app.modules.market import service as market_service
    from app.modules.watchlist.models import Watchlist, WatchlistItem
    from app.plugins.providers import MARKET_OVERVIEW_CACHE_KEY

    market_service.clear_kline_cache()
    db = create_sqlite_test_session()
    intraday_cache.clear()
    try:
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
            asset_id="600036.SSE",
            market="CN",
            exchange="SSE",
            symbol="600036",
            name="招商银行",
            asset_type="STOCK",
            is_active=True,
        )
        db.add_all([idx, stk])
        db.add_all(
            [
                DailyQuote(
                    asset_id="000001.SSE",
                    trade_date=date(2026, 12, 10),
                    open=Decimal("3640.00"),
                    high=Decimal("3660.00"),
                    low=Decimal("3630.00"),
                    close=Decimal("3650.00"),
                    adj_factor=Decimal("1.000000"),
                ),
                DailyQuote(
                    asset_id="600036.SSE",
                    trade_date=date(2026, 12, 10),
                    open=Decimal("42.00"),
                    high=Decimal("42.60"),
                    low=Decimal("41.80"),
                    close=Decimal("42.50"),
                    pe_ttm=Decimal("6.5000"),
                    adj_factor=Decimal("1.000000"),
                ),
            ]
        )
        wl = Watchlist(user_id="default", name="默认自选", is_default=True, sort_order=0)
        db.add(wl)
        db.flush()
        db.add(WatchlistItem(user_id="default", watchlist_id=wl.id, asset_id="600036.SSE"))
        db.commit()

        # 仅写入 SPOT 批量快照，分时缓存为空
        intraday_cache.set(
            "SPOT:000001.SSE",
            [
                {
                    "trade_date": "2026-12-11",
                    "timestamp": "2026-12-11 15:00:00",
                    "open": Decimal("3620.0000"),
                    "high": Decimal("3640.0000"),
                    "low": Decimal("3610.0000"),
                    "close": Decimal("3613.5000"),
                    "amount": Decimal("850000000000.0000"),
                }
            ],
        )
        intraday_cache.set(
            "SPOT:600036.SSE",
            [
                {
                    "trade_date": "2026-12-11",
                    "timestamp": "2026-12-11 15:00:00",
                    "open": Decimal("42.6000"),
                    "high": Decimal("43.5000"),
                    "low": Decimal("42.4000"),
                    "close": Decimal("43.3500"),
                    "amount": Decimal("4500000000.0000"),
                }
            ],
        )
        intraday_cache.set(
            MARKET_OVERVIEW_CACHE_KEY,
            [
                {
                    "up_count": 2800,
                    "flat_count": 150,
                    "down_count": 2200,
                    "total_amount": Decimal("1710000000000.0000"),
                    "as_of_date": "2026-12-11",
                }
            ],
        )

        app = build_test_app_with_db(db)
        ov = asgi_request(app, "GET", "/api/v1/market/overview")
        assert ov.status_code == 200
        ov_data = ov.json()
        assert ov_data["indices"][0]["quote"]["trade_date"] == "2026-12-11"
        assert ov_data["indices"][0]["quote"]["close"] == "3613.5000"
        assert ov_data["indices"][0]["quote"]["change_pct"] == "-0.010000"
        assert ov_data["indices"][0]["sparkline"] == []

        wq = asgi_request(
            app,
            "POST",
            "/api/v1/watchlist/query",
            json_body={"watchlist_id": wl.id, "include_intraday": True},
        )
        assert wq.status_code == 200
        wq_data = wq.json()
        assert wq_data["items"][0]["quote"]["trade_date"] == "2026-12-11"
        assert wq_data["items"][0]["quote"]["close"] == "43.3500"
        assert wq_data["items"][0]["quote"]["change_pct"] == "0.020000"
        assert wq_data["items"][0]["sparkline"] == []
    finally:
        market_service.clear_kline_cache()
        intraday_cache.clear()
        db.close()


def test_v012_overview_delta_realtime_snapshot_peers_and_boards_offline() -> None:
    """校验 v0.1.2 大盘昨日成交额放缩量对比、涨跌停/活跃度、盘口快照、同行列表与板块离线响应。"""
    from app.modules.market import boards as market_boards
    from app.plugins.providers import MARKET_OVERVIEW_CACHE_KEY

    db = create_sqlite_test_session()
    intraday_cache.clear()
    market_boards.clear_board_cache()
    try:
        db.add_all(
            [
                Asset(
                    asset_id="000001.SSE",
                    market="CN",
                    exchange="SSE",
                    symbol="000001",
                    name="上证指数",
                    asset_type="INDEX",
                    is_active=True,
                ),
                Asset(
                    asset_id="399001.SZSE",
                    market="CN",
                    exchange="SZSE",
                    symbol="399001",
                    name="深证成指",
                    asset_type="INDEX",
                    is_active=True,
                ),
                Asset(
                    asset_id="600519.SSE",
                    market="CN",
                    exchange="SSE",
                    symbol="600519",
                    name="贵州茅台",
                    asset_type="STOCK",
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
                    industry_name="白酒",
                    is_active=True,
                ),
            ]
        )
        # 种子昨日两市成交额：600B + 700B = 1300B
        db.add_all(
            [
                DailyQuote(
                    asset_id="000001.SSE",
                    trade_date=date(2026, 12, 10),
                    close=Decimal("3320.00"),
                    amount=Decimal("600000000000.0000"),
                    adj_factor=Decimal("1.0"),
                ),
                DailyQuote(
                    asset_id="399001.SZSE",
                    trade_date=date(2026, 12, 10),
                    close=Decimal("10500.00"),
                    amount=Decimal("700000000000.0000"),
                    adj_factor=Decimal("1.0"),
                ),
                DailyQuote(
                    asset_id="600519.SSE",
                    trade_date=date(2026, 12, 10),
                    close=Decimal("1500.00"),
                    total_market_cap=Decimal("1900000000000"),
                    adj_factor=Decimal("1.0"),
                ),
                DailyQuote(
                    asset_id="000858.SZSE",
                    trade_date=date(2026, 12, 10),
                    close=Decimal("140.00"),
                    total_market_cap=Decimal("540000000000"),
                    adj_factor=Decimal("1.0"),
                ),
                DailyQuote(
                    asset_id="000568.SZSE",
                    trade_date=date(2026, 12, 10),
                    close=Decimal("130.00"),
                    total_market_cap=Decimal("190000000000"),
                    adj_factor=Decimal("1.0"),
                ),
            ]
        )
        db.commit()

        intraday_cache.set(
            MARKET_OVERVIEW_CACHE_KEY,
            [
                {
                    "up_count": 3500,
                    "flat_count": 120,
                    "down_count": 1400,
                    "limit_up_count": 92,
                    "limit_down_count": 7,
                    "activity_pct": Decimal("0.7120"),
                    "total_amount": Decimal("1430000000000.0000"),
                    "as_of_date": "2026-12-11",
                }
            ],
        )
        intraday_cache.set(
            "SPOT:600519.SSE",
            [
                {
                    "trade_date": "2026-12-11",
                    "timestamp": "2026-12-11 14:35:00",
                    "open": Decimal("1505.0000"),
                    "high": Decimal("1530.0000"),
                    "low": Decimal("1498.0000"),
                    "close": Decimal("1520.0000"),
                    "bids": [{"price": Decimal("1519.8000"), "volume": 120}],
                    "asks": [{"price": Decimal("1520.0000"), "volume": 80}],
                    "bid_ask_diff": 40,
                    "bid_ask_ratio": Decimal("0.2000"),
                    "outer_vol": 15000,
                    "inner_vol": 12000,
                    "volume_ratio": Decimal("1.18"),
                    "amplitude": Decimal("0.021300"),
                    "limit_up": Decimal("1650.0000"),
                    "limit_down": Decimal("1350.0000"),
                    "circulating_market_cap": Decimal("1910000000000.0000"),
                }
            ],
        )

        app = build_test_app_with_db(db)

        ov = asgi_request(app, "GET", "/api/v1/market/overview")
        assert ov.status_code == 200
        ov_data = ov.json()
        assert ov_data["prev_total_amount"] == "1300000000000.0000"
        assert ov_data["amount_delta"] == "130000000000.0000"
        assert ov_data["amount_delta_pct"] == "0.100000"
        assert ov_data["breadth"]["limit_up_count"] == 92
        assert ov_data["breadth"]["limit_down_count"] == 7
        assert ov_data["breadth"]["activity_pct"] == "0.7120"

        detail = asgi_request(app, "GET", "/api/v1/assets/600519.SSE")
        assert detail.status_code == 200
        snap = detail.json()["realtime_snapshot"]
        assert snap is not None
        assert snap["bid_ask_diff"] == 40
        assert snap["bid_ask_ratio"] == "0.2000"
        assert snap["bids"][0] == {"price": "1519.8000", "volume": 120}
        assert snap["volume_ratio"] == "1.18"
        assert snap["limit_up"] == "1650.0000"

        peers = asgi_request(app, "GET", "/api/v1/assets/600519.SSE/peers")
        assert peers.status_code == 200
        peers_data = peers.json()
        assert peers_data["industry_name"] == "白酒"
        assert [it["asset_id"] for it in peers_data["items"]] == ["000858.SZSE", "000568.SZSE"]

        encoded_board = quote("白酒")
        bk_kline = asgi_request(
            app, "GET", f"/api/v1/market/boards/{encoded_board}/kline?period=1D"
        )
        assert bk_kline.status_code == 200
        assert bk_kline.json()["asset_id"] == "BOARD:白酒"
        assert bk_kline.json()["bars"] == []

        bk_intra = asgi_request(
            app, "GET", f"/api/v1/market/boards/{encoded_board}/intraday?range=1D"
        )
        assert bk_intra.status_code == 200
        assert bk_intra.json()["asset_id"] == "BOARD:白酒"
        assert bk_intra.json()["bars"] == []
    finally:
        market_boards.clear_board_cache()
        intraday_cache.clear()
        db.close()


def test_intraday_endpoint_filters_1d_to_latest_day_and_preserves_5d() -> None:
    """校验 1D 分时接口仅返回最新交易日数据（不混入前一日），5D 保留多日序列。"""
    db = create_sqlite_test_session()
    intraday_cache.clear()
    try:
        db.add(
            Asset(
                asset_id="600036.SSE",
                market="CN",
                exchange="SSE",
                symbol="600036",
                name="招商银行",
                asset_type="STOCK",
                is_active=True,
            )
        )
        db.add(
            DailyQuote(
                asset_id="600036.SSE",
                trade_date=date(2026, 12, 10),
                close=Decimal("40.00"),
                prev_close=Decimal("39.50"),
                adj_factor=Decimal("1.0"),
            )
        )
        db.commit()

        intraday_cache.set(
            "600036.SSE:STOCK",
            [
                {"timestamp": "2026-12-10 14:59:00", "price": Decimal("40.00")},
                {"timestamp": "2026-12-10 15:00:00", "price": Decimal("40.00")},
                {"timestamp": "2026-12-11 09:30:00", "price": Decimal("40.50")},
                {"timestamp": "2026-12-11 09:31:00", "price": Decimal("40.80")},
            ],
        )

        app = build_test_app_with_db(db)
        resp_1d = asgi_request(
            app, "GET", "/api/v1/market/assets/600036.SSE/intraday?range=1D&period=1"
        )
        assert resp_1d.status_code == 200
        bars_1d = resp_1d.json()["bars"]
        assert [b["bar_time"] for b in bars_1d] == ["2026-12-11 09:30:00", "2026-12-11 09:31:00"]

        resp_5d = asgi_request(
            app, "GET", "/api/v1/market/assets/600036.SSE/intraday?range=5D&period=1"
        )
        assert resp_5d.status_code == 200
        assert len(resp_5d.json()["bars"]) == 4
    finally:
        intraday_cache.clear()
        db.close()


def test_kline_valuation_reports_syncing_while_valuation_pending(monkeypatch) -> None:
    """日线已落库但历史估值仍在同步时，include_valuation=true 应返回 SYNCING 且不误缓存 READY。"""
    from app.core.config import settings
    from app.modules.market import service as market_service

    db = create_sqlite_test_session()
    try:
        db.add(
            Asset(
                asset_id="000858.SZSE",
                market="CN",
                exchange="SZSE",
                symbol="000858",
                name="五粮液",
                asset_type="STOCK",
                is_active=True,
            )
        )
        db.add_all(
            [
                DailyQuote(
                    asset_id="000858.SZSE",
                    trade_date=date(2026, 3, 2),
                    open=Decimal("120.00"),
                    high=Decimal("122.00"),
                    low=Decimal("119.00"),
                    close=Decimal("121.00"),
                    adj_factor=Decimal("1.0"),
                ),
                DailyQuote(
                    asset_id="000858.SZSE",
                    trade_date=date(2026, 3, 3),
                    open=Decimal("121.00"),
                    high=Decimal("123.00"),
                    low=Decimal("120.50"),
                    close=Decimal("122.50"),
                    adj_factor=Decimal("1.0"),
                ),
                SyncState(
                    target_key="000858.SZSE",
                    data_type="VALUATION",
                    provider="akshare",
                    status="RUNNING",
                    retry_count=0,
                    last_attempt_at=datetime.now(UTC) - timedelta(seconds=10),
                ),
            ]
        )
        db.commit()

        app = build_test_app_with_db(db)
        monkeypatch.setattr(settings, "enable_live_sync", True)
        monkeypatch.setattr(market_service, "warmup_batch_spot_cache", lambda *a, **kw: {})
        monkeypatch.setattr(market_service, "warmup_intraday_cache", lambda *a, **kw: None)
        resp_syncing = asgi_request(
            app,
            "GET",
            "/api/v1/market/assets/000858.SZSE/kline?period=1D&adjust=none&include_valuation=true&include_intraday=false",
        )
        assert resp_syncing.status_code == 200
        body_syncing = resp_syncing.json()
        assert body_syncing["freshness"]["sync_status"] == "SYNCING"
        assert body_syncing["freshness"]["retry_after_sec"] == 3

        # 估值回填完成后，立刻变为 READY 且带出估值字段
        for q in db.query(DailyQuote).filter(DailyQuote.asset_id == "000858.SZSE").all():
            q.pe_ttm = Decimal("15.20")
            q.pb = Decimal("3.40")
        val_state = db.get(SyncState, ("000858.SZSE", "VALUATION"))
        assert val_state is not None
        val_state.status = "SUCCESS"
        db.commit()

        resp_ready = asgi_request(
            app,
            "GET",
            "/api/v1/market/assets/000858.SZSE/kline?period=1D&adjust=none&include_valuation=true&include_intraday=false",
        )
        assert resp_ready.status_code == 200
        body_ready = resp_ready.json()
        assert body_ready["freshness"]["sync_status"] == "READY"
        assert len(body_ready["bars"]) == 2
        assert body_ready["bars"][-1]["pe_ttm"] == "15.2000"
    finally:
        db.close()
