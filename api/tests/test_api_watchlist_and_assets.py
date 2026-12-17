"""自选分组、标的主数据搜索/详情、指标目录与统一选股查询端到端离线测试。"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from urllib.parse import quote

from app.modules.assets.models import Asset
from app.modules.market.models import DailyQuote
from app.modules.watchlist.models import Watchlist
from tests.asgi_helper import asgi_request
from tests.db_helper import build_test_app_with_db, create_sqlite_test_session


def _seed_assets_and_quotes(db) -> None:
    stock_a = Asset(
        asset_id="600519.SSE",
        market="CN",
        exchange="SSE",
        symbol="600519",
        name="贵州茅台",
        pinyin="GZMT",
        asset_type="STOCK",
        industry_name="白酒",
        list_date=date(2001, 8, 27),
        is_active=True,
    )
    stock_b = Asset(
        asset_id="000001.SZSE",
        market="CN",
        exchange="SZSE",
        symbol="000001",
        name="平安银行",
        pinyin="PAYH",
        asset_type="STOCK",
        industry_name="银行",
        report_template="BANK",
        is_active=True,
    )
    etf_c = Asset(
        asset_id="510300.SSE",
        market="CN",
        exchange="SSE",
        symbol="510300",
        name="沪深300ETF",
        pinyin="HS300ETF",
        asset_type="ETF",
        is_active=True,
    )
    inactive = Asset(
        asset_id="600001.SSE",
        market="CN",
        exchange="SSE",
        symbol="600001",
        name="退市样本",
        pinyin="TSYB",
        asset_type="STOCK",
        is_active=False,
    )
    db.add_all([stock_a, stock_b, etf_c, inactive])

    base_day = date(2026, 2, 1)
    for i in range(10):
        dt = base_day + timedelta(days=i)
        close_a = Decimal("1500.00") + Decimal(i) * Decimal("10.00")
        db.add(
            DailyQuote(
                asset_id="600519.SSE",
                trade_date=dt,
                open=close_a - Decimal("5.00"),
                high=close_a + Decimal("15.00"),
                low=close_a - Decimal("15.00"),
                close=close_a,
                prev_close=close_a - Decimal("10.00"),
                change_pct=Decimal("0.0067"),
                volume=Decimal("10000"),
                amount=close_a * Decimal("10000"),
                adj_factor=Decimal("1.000000") if i < 5 else Decimal("2.000000"),
                pe_ttm=Decimal("25.50"),
                pb=Decimal("7.10"),
            )
        )
        close_b = Decimal("12.00") + Decimal(i) * Decimal("0.10")
        db.add(
            DailyQuote(
                asset_id="000001.SZSE",
                trade_date=dt,
                open=close_b,
                high=close_b + Decimal("0.20"),
                low=close_b - Decimal("0.20"),
                close=close_b,
                prev_close=close_b - Decimal("0.10"),
                change_pct=Decimal("0.0080"),
                volume=Decimal("50000"),
                amount=close_b * Decimal("50000"),
                adj_factor=Decimal("1.000000"),
                pe_ttm=Decimal("6.50"),
                pb=Decimal("0.65"),
            )
        )

    db.add(
        Watchlist(
            user_id="default",
            name="默认自选",
            description="系统默认",
            is_default=True,
            sort_order=0,
        )
    )
    db.commit()


def test_assets_search_detail_and_metrics_catalog() -> None:
    """验证模糊搜索、详情 SYNCING/READY 分支、DecimalStr 序列化与指标目录接口。"""
    db = create_sqlite_test_session()
    try:
        _seed_assets_and_quotes(db)
        app = build_test_app_with_db(db)

        search_resp = asgi_request(app, "GET", "/api/v1/assets/search?q=gzmt&asset_types=STOCK")
        assert search_resp.status_code == 200
        body = search_resp.json()
        assert body["total"] == 1
        assert body["items"][0]["asset_id"] == "600519.SSE"
        assert body["items"][0]["in_default_watchlist"] is False

        # 空关键字查询与稳定分页（limit=2, offset=0/2）
        empty_all = asgi_request(app, "GET", "/api/v1/assets/search?limit=2&offset=0")
        assert empty_all.status_code == 200
        page1 = empty_all.json()
        assert page1["total"] == 3
        assert len(page1["items"]) == 2
        assert page1["has_more"] is True

        empty_p2 = asgi_request(app, "GET", "/api/v1/assets/search?limit=2&offset=2")
        assert empty_p2.status_code == 200
        page2 = empty_p2.json()
        assert len(page2["items"]) == 1
        assert page2["has_more"] is False
        assert not (
            {i["asset_id"] for i in page1["items"]} & {i["asset_id"] for i in page2["items"]}
        )

        empty_etf = asgi_request(app, "GET", "/api/v1/assets/search?asset_types=ETF")
        assert empty_etf.status_code == 200
        assert [item["asset_id"] for item in empty_etf.json()["items"]] == ["510300.SSE"]

        inactive_resp = asgi_request(
            app, "GET", f"/api/v1/assets/search?q={quote('退市')}&include_inactive=true"
        )
        assert inactive_resp.status_code == 200
        assert inactive_resp.json()["total"] == 1

        detail_syncing = asgi_request(app, "GET", "/api/v1/assets/510300.SSE")
        assert detail_syncing.status_code == 200
        assert detail_syncing.json()["freshness"]["sync_status"] == "SYNCING"

        detail_ready = asgi_request(app, "GET", "/api/v1/assets/600519.SSE?valuation_window=10Y")
        assert detail_ready.status_code == 200
        d_json = detail_ready.json()
        assert d_json["freshness"]["sync_status"] == "READY"
        assert isinstance(d_json["latest_quote"]["open"], str)
        assert isinstance(d_json["latest_quote"]["high"], str)
        assert isinstance(d_json["latest_quote"]["low"], str)
        assert isinstance(d_json["latest_quote"]["close"], str)
        assert Decimal(d_json["latest_quote"]["open"]) == Decimal("1585.00")
        assert Decimal(d_json["latest_quote"]["high"]) == Decimal("1605.00")
        assert Decimal(d_json["latest_quote"]["low"]) == Decimal("1575.00")
        assert d_json["latest_quote"]["open"] != d_json["latest_quote"]["close"]
        assert d_json["metrics"]["ret_5d"]["value"] is not None

        not_found = asgi_request(app, "GET", "/api/v1/assets/999999.SSE")
        assert not_found.status_code == 404
        assert not_found.json()["error_code"] == "ASSET_NOT_FOUND"

        cat_etf = asgi_request(app, "GET", "/api/v1/metrics/catalog?asset_type=ETF")
        assert cat_etf.status_code == 200
        cat_ids = {item["id"] for item in cat_etf.json()["items"]}
        assert "ret_5d" in cat_ids
        assert "pe_ttm_pct_5y" not in cat_ids
        assert "params" in cat_etf.json()["items"][0]
    finally:
        db.close()


def test_watchlist_crud_meta_upsert_and_unified_query() -> None:
    """覆盖分组 CRUD、冲突/默认保护、元信息显式置空、选股过滤与 NULL 置底排序。"""
    db = create_sqlite_test_session()
    try:
        _seed_assets_and_quotes(db)
        app = build_test_app_with_db(db)

        wl_list = asgi_request(app, "GET", "/api/v1/watchlists").json()
        default_id = wl_list["items"][0]["id"]

        created = asgi_request(
            app,
            "POST",
            "/api/v1/watchlists",
            json_body={"name": "高股息观察", "description": "长期持有"},
        )
        assert created.status_code == 201
        second_id = created.json()["id"]

        conflict = asgi_request(app, "POST", "/api/v1/watchlists", json_body={"name": "高股息观察"})
        assert conflict.status_code == 409
        assert conflict.json()["error_code"] == "WATCHLIST_NAME_CONFLICT"

        protected = asgi_request(app, "DELETE", f"/api/v1/watchlists/{default_id}")
        assert protected.status_code == 400
        assert protected.json()["error_code"] == "DEFAULT_WATCHLIST_PROTECTED"

        reordered = asgi_request(
            app,
            "PUT",
            "/api/v1/watchlists/reorder",
            json_body={"ordered_ids": [second_id, default_id]},
        )
        assert reordered.status_code == 200
        ordered_list = asgi_request(app, "GET", "/api/v1/watchlists").json()["items"]
        assert [g["id"] for g in ordered_list] == [second_id, default_id]

        add_res = asgi_request(
            app,
            "POST",
            f"/api/v1/watchlists/{second_id}/items",
            json_body={"asset_ids": ["600519.SSE", "000001.SZSE", "510300.SSE", "600519.SSE"]},
        )
        assert add_res.status_code == 200
        assert add_res.json() == {"added_count": 3, "skipped_count": 0}

        add_again = asgi_request(
            app,
            "POST",
            f"/api/v1/watchlists/{second_id}/items",
            json_body={"asset_ids": ["600519.SSE"]},
        )
        assert add_again.json() == {"added_count": 0, "skipped_count": 1}

        meta_resp = asgi_request(
            app,
            "PATCH",
            "/api/v1/assets/600519.SSE/meta",
            json_body={
                "tags": [{"label": "核心龙头", "color": "#ef4444"}],
                "note": "长线观察",
                "target_buy_price": "1600.0000",
                "target_sell_price": "1550.0000",
                "alert_rules": [
                    {
                        "rule_id": 1,
                        "metric": "ret_5d",
                        "op": ">",
                        "threshold": "0.0010",
                        "enabled": True,
                    },
                    {
                        "rule_id": 2,
                        "metric": "retired_custom_metric",
                        "op": ">",
                        "threshold": "1.0",
                        "enabled": True,
                    },
                ],
            },
        )
        assert meta_resp.status_code == 200
        assert meta_resp.json()["target_buy_price"] == "1600.0000"

        query_resp = asgi_request(
            app,
            "POST",
            "/api/v1/watchlist/query",
            json_body={
                "watchlist_id": second_id,
                "metrics": ["ret_5d", "buy_gap_pct"],
                "sort_by": "pe_ttm",
                "sort_order": "desc",
                "include_intraday": True,
            },
        )
        assert query_resp.status_code == 200
        q_items = query_resp.json()["items"]
        assert [row["asset"]["asset_id"] for row in q_items] == [
            "600519.SSE",
            "000001.SZSE",
            "510300.SSE",
        ]
        alerts = q_items[0]["triggered_alerts"]
        assert {a["source"] for a in alerts} == {"TARGET_BUY", "TARGET_SELL", "RULE"}
        assert any(a["status"] == "UNKNOWN_METRIC" for a in alerts)

        bad_filter = asgi_request(
            app,
            "POST",
            "/api/v1/watchlist/query",
            json_body={
                "filters": [{"metric": "pe_ttm", "op": "~=", "value": "10"}],
            },
        )
        assert bad_filter.status_code == 422
        assert bad_filter.json()["error_code"] == "INVALID_FILTER_OP"

        clear_meta = asgi_request(
            app,
            "PATCH",
            "/api/v1/assets/600519.SSE/meta",
            json_body={
                "note": None,
                "target_buy_price": None,
                "price_levels": [
                    {
                        "id": "sup_1",
                        "price": "1480.50",
                        "label": "年线支撑",
                        "kind": "SUPPORT",
                        "color": "#22c55e",
                    }
                ],
            },
        )
        assert clear_meta.status_code == 200
        assert clear_meta.json()["note"] is None
        assert clear_meta.json()["target_buy_price"] is None
        assert clear_meta.json()["target_sell_price"] == "1550.0000"
        assert len(clear_meta.json()["price_levels"]) == 1
        assert clear_meta.json()["price_levels"][0]["price"] == "1480.5000"
        assert clear_meta.json()["price_levels"][0]["kind"] == "SUPPORT"

        bad_level = asgi_request(
            app,
            "PATCH",
            "/api/v1/assets/600519.SSE/meta",
            json_body={"price_levels": [{"price": "-10", "label": "非法负价", "kind": "CUSTOM"}]},
        )
        assert bad_level.status_code == 422

        del_group = asgi_request(app, "DELETE", f"/api/v1/watchlists/{second_id}")
        assert del_group.status_code == 204
        # 删除分组后，用户元信息仍然保留
        detail_after = asgi_request(app, "GET", "/api/v1/assets/600519.SSE").json()
        assert detail_after["meta"]["user_meta"]["target_sell_price"] == "1550.0000"
    finally:
        db.close()


def test_watchlist_query_triggers_background_intraday_warmup_when_live(monkeypatch) -> None:
    """启用实时同步且分时未命中缓存时，自选查询应触发单飞预热并返回 SYNCING 与 sparkline=None。"""
    from app.core.config import settings
    from app.modules.watchlist import service as watchlist_service
    from app.plugins.providers import intraday_cache

    db = create_sqlite_test_session()
    intraday_cache.clear()
    warmed_ids: list[str] = []
    synced_daily_ids: list[str] = []
    try:
        _seed_assets_and_quotes(db)
        app = build_test_app_with_db(db)
        add_resp = asgi_request(
            app,
            "POST",
            "/api/v1/watchlists/1/items",
            json_body={"asset_ids": ["600519.SSE"]},
        )
        assert add_resp.status_code == 200

        monkeypatch.setattr(settings, "enable_live_sync", True)
        monkeypatch.setattr(
            watchlist_service,
            "probe_market_latest_trade_date",
            lambda _provider: date(2026, 2, 10),
        )
        monkeypatch.setattr(
            watchlist_service,
            "_schedule_watchlist_intraday_warmup",
            lambda aid, _atype, _pc: warmed_ids.append(aid),
        )
        monkeypatch.setattr(
            watchlist_service,
            "_schedule_watchlist_daily_sync",
            lambda aid: synced_daily_ids.append(aid),
        )
        spot_batch_specs: list[list[tuple[str, str]]] = []
        monkeypatch.setattr(
            watchlist_service,
            "warmup_batch_spot_cache",
            lambda specs, **_kwargs: spot_batch_specs.append(list(specs)) or {},
        )

        resp = asgi_request(
            app,
            "POST",
            "/api/v1/watchlist/query",
            json_body={"watchlist_id": 1, "include_intraday": True},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["freshness"]["sync_status"] == "SYNCING"
        assert body["items"][0]["sparkline"] is None
        assert warmed_ids == ["600519.SSE"]
        assert synced_daily_ids == []
        assert spot_batch_specs == [[("600519.SSE", "STOCK")]]
    finally:
        intraday_cache.clear()
        settings.enable_live_sync = False
        db.close()


def test_watchlist_query_does_not_loop_syncing_when_daily_lags(monkeypatch) -> None:
    """标的日线水位滞后但刚完成 SUCCESS 同步（如 ETF 未更新日线/停牌）时，不得反复触发 SYNCING。"""
    from datetime import UTC, datetime

    from app.core.config import settings
    from app.modules.assets.models import SyncState
    from app.modules.watchlist import service as watchlist_service
    from app.plugins.providers import intraday_cache

    db = create_sqlite_test_session()
    intraday_cache.clear()
    synced_daily_ids: list[str] = []
    try:
        _seed_assets_and_quotes(db)
        lagged_day = date(2026, 2, 9)
        market_day = date(2026, 2, 10)
        now = datetime.now(UTC)
        db.add(
            DailyQuote(
                asset_id="510300.SSE",
                trade_date=lagged_day,
                open=Decimal("3.8500"),
                high=Decimal("3.9000"),
                low=Decimal("3.8200"),
                close=Decimal("3.8800"),
                prev_close=Decimal("3.8400"),
                change_pct=Decimal("0.0104"),
                volume=Decimal("100000"),
                amount=Decimal("388000"),
                adj_factor=Decimal("1.000000"),
            )
        )
        db.add(
            SyncState(
                target_key="510300.SSE",
                data_type="DAILY_QUOTE",
                provider="akshare",
                watermark_date=lagged_day,
                status="SUCCESS",
                retry_count=0,
                last_attempt_at=now,
                last_success_at=now,
            )
        )
        db.commit()

        app = build_test_app_with_db(db)
        add_resp = asgi_request(
            app,
            "POST",
            "/api/v1/watchlists/1/items",
            json_body={"asset_ids": ["510300.SSE"]},
        )
        assert add_resp.status_code == 200

        intraday_cache.set(
            "510300.SSE:ETF",
            [
                {"bar_time": "2026-02-10T09:31:00+08:00", "price": Decimal("3.8900")},
                {"bar_time": "2026-02-10T09:32:00+08:00", "price": Decimal("3.9000")},
            ],
        )
        monkeypatch.setattr(settings, "enable_live_sync", True)
        monkeypatch.setattr(
            watchlist_service,
            "probe_market_latest_trade_date",
            lambda _provider: market_day,
        )
        monkeypatch.setattr(
            watchlist_service,
            "_schedule_watchlist_daily_sync",
            lambda aid: synced_daily_ids.append(aid),
        )
        monkeypatch.setattr(
            watchlist_service,
            "warmup_batch_spot_cache",
            lambda _specs, **_kwargs: {},
        )

        resp = asgi_request(
            app,
            "POST",
            "/api/v1/watchlist/query",
            json_body={"watchlist_id": 1, "include_intraday": True},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["freshness"]["sync_status"] == "READY"
        assert synced_daily_ids == []
    finally:
        intraday_cache.clear()
        settings.enable_live_sync = False
        db.close()
