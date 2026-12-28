"""数据同步执行器、分列不覆写 UPSERT、除权修复、Singleflight 与调度器离线单元测试。"""

from __future__ import annotations

import json
import logging
import threading
import time
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from app.core.logging import setup_logging
from app.core.resilience import BreakerRegistry
from app.modules.assets.models import Asset, SyncState
from app.modules.market.models import DailyQuote
from app.modules.sync.executor import (
    SingleflightCoordinator,
    collect_watched_pool_asset_ids,
    sync_asset_daily_quotes,
    sync_asset_list,
    sync_asset_valuation,
    sync_watched_pool,
)
from app.modules.watchlist.models import TradeRecord, UserAssetMeta
from app.plugins.providers import AKShareProvider, IntradayCache, to_pinyin_initials
from app.scheduler.jobs import build_scheduler
from tests.db_helper import create_sqlite_test_session_factory


class _SyncMockAKShare:
    def __init__(self) -> None:
        self.drop_old_stock = False
        self.adj_repaired = False
        self.fail_daily = False

    def stock_info_a_code_name(self) -> list[dict[str, str]]:
        rows = [{"code": "600519", "name": "贵州茅台"}]
        if not self.drop_old_stock:
            rows.append({"code": "600001", "name": "邯郸钢铁"})
        return rows

    def fund_etf_category_sina(self, *, symbol: str = "ETF基金") -> list[dict[str, str]]:
        _ = symbol
        return [{"代码": "sh510300", "名称": "沪深300ETF"}]

    def index_zh_spot_sina(self) -> list[dict[str, str]]:
        return [{"代码": "sh000001", "名称": "上证指数"}]

    def index_zh_daily_sina(self, *, symbol: str) -> list[dict[str, Any]]:
        _ = symbol
        d = (date.today() - timedelta(days=1)).isoformat()
        return [{"date": d, "open": 3300, "high": 3350, "low": 3290, "close": 3340, "volume": 100}]

    def fund_etf_hist_sina(self, *, symbol: str) -> list[dict[str, Any]]:
        _ = symbol
        d = (date.today() - timedelta(days=1)).isoformat()
        return [{"date": d, "open": 3.80, "high": 3.90, "low": 3.78, "close": 3.85, "volume": 5000}]

    def fund_etf_dividend_sina(self, *, symbol: str) -> list[dict[str, Any]]:
        _ = symbol
        return []

    def stock_zh_a_hist_sina(
        self, *, symbol: str, start_date: str = "", end_date: str = "", adjust: str = ""
    ) -> list[dict[str, Any]]:
        _ = (symbol, start_date, end_date)
        if self.fail_daily:
            raise TimeoutError("network timeout")
        d1 = (date.today() - timedelta(days=2)).isoformat()
        d2 = (date.today() - timedelta(days=1)).isoformat()
        if adjust == "hfq-factor":
            f2 = "1.250000" if not self.adj_repaired else "1.300000"
            return [
                {"date": "1900-01-01", "hfq_factor": "1.0"},
                {"date": d1, "hfq_factor": "1.250000"},
                {"date": d2, "hfq_factor": f2},
            ]
        return [
            {
                "date": d1,
                "open": 10.0,
                "high": 10.2,
                "low": 9.8,
                "close": 10.1,
                "volume": 1000,
                "amount": 10100,
            },
            {
                "date": d2,
                "open": 10.1,
                "high": 10.4,
                "low": 10.0,
                "close": 10.3,
                "volume": 1200,
                "amount": 12360,
            },
        ]

    def stock_value_em(self, *, symbol: str) -> list[dict[str, Any]]:
        _ = symbol
        d1 = (date.today() - timedelta(days=2)).isoformat()
        d2 = (date.today() - timedelta(days=1)).isoformat()
        return [
            {
                "数据日期": d1,
                "PE(TTM)": 25.10,
                "市净率": 7.05,
                "市销率": 8.10,
                "总市值": 1900000000000,
            },
            {
                "数据日期": d2,
                "PE(TTM)": 25.60,
                "市净率": 7.15,
                "市销率": 8.20,
                "总市值": 1950000000000,
            },
        ]


def _make_provider(mock_ak: _SyncMockAKShare) -> AKShareProvider:
    breakers = BreakerRegistry(
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )
    return AKShareProvider(
        breakers=breakers,
        cache=IntradayCache(default_ttl_sec=60),
        akshare_module=mock_ak,
    )


def test_sync_asset_list_pinyin_and_deactivation() -> None:
    """验证目录同步生成拼音首字母、幂等更新与退市代码自动置灰。"""
    assert to_pinyin_initials("贵州茅台") == "GZMT"

    session_factory = create_sqlite_test_session_factory()
    mock_ak = _SyncMockAKShare()
    provider = _make_provider(mock_ak)

    with session_factory() as db:
        summary1 = sync_asset_list(db, provider)
        assert summary1["upserted"] == 4
        assert summary1["deactivated"] == 0

        mao = db.get(Asset, "600519.SSE")
        assert mao is not None
        assert mao.pinyin == "GZMT"
        assert mao.exchange == "SSE"

        mock_ak.drop_old_stock = True
        summary2 = sync_asset_list(db, provider)
        assert summary2["deactivated"] == 1

        old = db.get(Asset, "600001.SSE")
        assert old is not None
        assert old.is_active is False

        state = db.get(SyncState, ("CN_ALL", "ASSET_LIST"))
        assert state is not None and state.status == "SUCCESS"


def test_column_scoped_upsert_adj_repair_and_retry_failure(tmp_path) -> None:
    """验证行情与估值严格分列写入互不覆盖、除权因子自动修复及失败累加退避。"""
    setup_logging(log_dir=tmp_path, log_level="INFO")
    session_factory = create_sqlite_test_session_factory()
    mock_ak = _SyncMockAKShare()
    provider = _make_provider(mock_ak)

    with session_factory() as db:
        sync_asset_list(db, provider)
        synced = sync_asset_daily_quotes(db, provider, "600519.SSE")
        assert synced == 2

        val_updated = sync_asset_valuation(db, provider, "600519.SSE")
        assert val_updated == 2

        d2 = date.today() - timedelta(days=1)
        row_before = db.get(DailyQuote, ("600519.SSE", d2))
        assert row_before is not None
        assert row_before.pe_ttm == Decimal("25.6000")
        assert row_before.adj_factor == Decimal("1.250000")

        # 触发除权因子变更增量重拉：必须修复 adj_factor 并完整保留既有 pe_ttm
        mock_ak.adj_repaired = True
        sync_asset_daily_quotes(db, provider, "600519.SSE", force=True)

        row_after = db.get(DailyQuote, ("600519.SSE", d2))
        assert row_after is not None
        assert row_after.adj_factor == Decimal("1.300000")
        assert row_after.pe_ttm == Decimal("25.6000")

        # 模拟全通道失败 -> L2 SyncState 状态流转至 FAILED 并累加 retry_count
        mock_ak.fail_daily = True
        failed_rows = sync_asset_daily_quotes(db, provider, "600519.SSE", force=True)
        assert failed_rows == 0
        failed_state = db.get(SyncState, ("600519.SSE", "DAILY_QUOTE"))
        assert failed_state is not None
        assert failed_state.status == "FAILED"
        assert failed_state.retry_count == 1

    for handler in logging.getLogger("app").handlers:
        handler.flush()
    events = [
        json.loads(line)["event"]
        for line in (tmp_path / "app.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    setup_logging(enable_file_handlers=False)
    assert "sync.adj_factor.repaired" in events


def test_watched_pool_union_watermark_skip_singleflight_and_scheduler() -> None:
    """验证关注池并集收集、水位自动跳过、Singleflight 去重及调度器 3 个任务注册。"""
    session_factory = create_sqlite_test_session_factory()
    mock_ak = _SyncMockAKShare()
    provider = _make_provider(mock_ak)

    with session_factory() as db:
        sync_asset_list(db, provider)
        db.add(UserAssetMeta(user_id="default", asset_id="600519.SSE", tags=[], alert_rules=[]))
        db.add(
            TradeRecord(
                user_id="default",
                asset_id="510300.SSE",
                side="BUY",
                trade_date=date.today() - timedelta(days=1),
                price=Decimal("3.8500"),
            )
        )
        db.commit()
        pool_ids = collect_watched_pool_asset_ids(db)
        assert set(pool_ids) == {"000001.SSE", "510300.SSE", "600519.SSE"}

    first_run = sync_watched_pool(session_factory, provider, force=False)
    assert first_run["synced_assets"] == 3
    assert first_run["skipped_watermark"] == 0

    second_run = sync_watched_pool(session_factory, provider, force=False)
    assert second_run["synced_assets"] == 0
    assert second_run["skipped_watermark"] == 3

    coord = SingleflightCoordinator(max_workers=2)
    counter_lock = threading.Lock()
    exec_count = 0

    def _slow_task() -> str:
        nonlocal exec_count
        time.sleep(0.05)
        with counter_lock:
            exec_count += 1
        return "done"

    f1 = coord.submit_dedup(("600519.SSE", "DAILY_QUOTE"), _slow_task)
    f2 = coord.submit_dedup(("600519.SSE", "DAILY_QUOTE"), _slow_task)
    assert f1 is f2
    assert f1.result(timeout=2) == "done"
    assert exec_count == 1

    scheduler = build_scheduler()
    job_ids = {job.id for job in scheduler.get_jobs()}
    assert job_ids == {
        "daily_asset_list_sync",
        "daily_watched_pool_sync",
        "daily_watched_pool_catchup",
        "startup_catchup_sync",
    }


def test_valuation_skipped_and_detail_deferred_when_daily_quotes_in_cooldown(monkeypatch) -> None:
    """本地无日线时不调用上游估值接口；日线处于 L2 冷却期时详情返回 DEFERRED 且不再阻塞请求。"""
    from datetime import UTC, datetime

    from app.core.config import settings
    from app.modules.assets.service import get_asset_detail

    session_factory = create_sqlite_test_session_factory()
    mock_ak = _SyncMockAKShare()
    val_calls = 0
    orig_val = mock_ak.stock_value_em

    def _tracked_val(*, symbol: str) -> list[dict[str, Any]]:
        nonlocal val_calls
        val_calls += 1
        return orig_val(symbol=symbol)

    monkeypatch.setattr(mock_ak, "stock_value_em", _tracked_val)
    provider = _make_provider(mock_ak)

    with session_factory() as db:
        sync_asset_list(db, provider)
        # 1) 尚无日线记录：sync_asset_valuation 必须直接跳过，不得请求 stock_value_em
        assert sync_asset_valuation(db, provider, "600519.SSE", force=False) == 0
        assert val_calls == 0

        # 2) 模拟 DAILY_QUOTE 处于 L2 失败冷却期
        db.add(
            SyncState(
                target_key="600519.SSE",
                data_type="DAILY_QUOTE",
                provider="akshare",
                status="FAILED",
                retry_count=1,
                last_attempt_at=datetime.now(UTC),
                error_message="upstream error",
            )
        )
        db.commit()

        monkeypatch.setattr(settings, "enable_live_sync", True)
        detail = get_asset_detail(db, asset_id="600519.SSE")
        assert detail.freshness is not None
        assert detail.freshness.sync_status == "DEFERRED"
        assert detail.freshness.retry_after_sec is not None
        assert detail.freshness.retry_after_sec > 0
        assert val_calls == 0


def test_sync_and_backfill_derive_prev_close_and_change_pct() -> None:
    """校验日线同步入库与存量回填均能补齐缺失的 prev_close 与 change_pct。"""
    from sqlalchemy import select

    from app.modules.sync.executor import backfill_missing_daily_quote_changes

    session_factory = create_sqlite_test_session_factory()
    mock_ak = _SyncMockAKShare()
    provider = _make_provider(mock_ak)

    with session_factory() as db:
        sync_asset_list(db, provider)
        written = sync_asset_daily_quotes(db, provider, "600519.SSE")
        assert written == 2

        quotes = list(
            db.scalars(
                select(DailyQuote)
                .where(DailyQuote.asset_id == "600519.SSE")
                .order_by(DailyQuote.trade_date.asc())
            ).all()
        )
        assert len(quotes) == 2
        assert quotes[1].prev_close == Decimal("10.1000")
        assert quotes[1].change_pct == Decimal("0.019802")

        # 清空昨收与涨跌幅模拟存量历史数据缺陷，再调用 backfill 自动修复
        quotes[1].prev_close = None
        quotes[1].change_pct = None
        db.commit()

        repaired = backfill_missing_daily_quote_changes(db)
        assert repaired == 1
        db.refresh(quotes[1])
        assert quotes[1].prev_close == Decimal("10.1000")
        assert quotes[1].change_pct == Decimal("0.019802")


def test_evaluate_daily_sync_need_cooldown_and_zombie_recovery() -> None:
    """验证滞后日线在 SUCCESS 冷却期内不再重爬，以及僵尸 RUNNING 态超时自动恢复。"""
    from datetime import UTC, datetime

    from app.modules.sync.executor import evaluate_daily_sync_need

    coord = SingleflightCoordinator(max_workers=1, heavy_workers=1)
    now = datetime(2026, 12, 17, 9, 35, 0, tzinfo=UTC)
    market_date = date(2026, 12, 17)
    lagged_date = date(2026, 12, 16)

    # 1) 本地水位已追平市场最新交易日 -> UP_TO_DATE
    assert (
        evaluate_daily_sync_need(
            "515220.SSE",
            latest_quote_date=market_date,
            latest_market_date=market_date,
            state=None,
            now=now,
            coordinator=coord,
        )
        == "UP_TO_DATE"
    )

    # 2) 无历史同步状态且水位滞后 -> SHOULD_SYNC
    assert (
        evaluate_daily_sync_need(
            "515220.SSE",
            latest_quote_date=lagged_date,
            latest_market_date=market_date,
            state=None,
            now=now,
            coordinator=coord,
        )
        == "SHOULD_SYNC"
    )

    # 3) 刚完成 SUCCESS（例如 ETF 日线尚未更新或停牌），5 分钟内应处于 COOLDOWN
    recent_success = SyncState(
        target_key="515220.SSE",
        data_type="DAILY_QUOTE",
        provider="akshare",
        watermark_date=lagged_date,
        status="SUCCESS",
        retry_count=0,
        last_attempt_at=now - timedelta(seconds=60),
        last_success_at=now - timedelta(seconds=60),
    )
    assert (
        evaluate_daily_sync_need(
            "515220.SSE",
            latest_quote_date=lagged_date,
            latest_market_date=market_date,
            state=recent_success,
            now=now,
            coordinator=coord,
        )
        == "COOLDOWN"
    )

    # 4) 超过 5 分钟冷却窗口后允许再次检查 -> SHOULD_SYNC
    expired_success = SyncState(
        target_key="515220.SSE",
        data_type="DAILY_QUOTE",
        provider="akshare",
        watermark_date=lagged_date,
        status="SUCCESS",
        retry_count=0,
        last_attempt_at=now - timedelta(seconds=301),
        last_success_at=now - timedelta(seconds=301),
    )
    assert (
        evaluate_daily_sync_need(
            "515220.SSE",
            latest_quote_date=lagged_date,
            latest_market_date=market_date,
            state=expired_success,
            now=now,
            coordinator=coord,
        )
        == "SHOULD_SYNC"
    )

    # 5) FAILED 处于 L2 退避冷却期内 -> COOLDOWN
    recent_failed = SyncState(
        target_key="515220.SSE",
        data_type="DAILY_QUOTE",
        provider="akshare",
        status="FAILED",
        retry_count=1,
        last_attempt_at=now - timedelta(seconds=30),
    )
    assert (
        evaluate_daily_sync_need(
            "515220.SSE",
            latest_quote_date=lagged_date,
            latest_market_date=market_date,
            state=recent_failed,
            now=now,
            coordinator=coord,
        )
        == "COOLDOWN"
    )

    # 6) DB 中 RUNNING 在 3 分钟内且无执行中任务 -> RUNNING；超 3 分钟 -> 僵尸态恢复 SHOULD_SYNC
    fresh_running = SyncState(
        target_key="515220.SSE",
        data_type="DAILY_QUOTE",
        provider="akshare",
        status="RUNNING",
        last_attempt_at=now - timedelta(seconds=30),
    )
    assert (
        evaluate_daily_sync_need(
            "515220.SSE",
            latest_quote_date=lagged_date,
            latest_market_date=market_date,
            state=fresh_running,
            now=now,
            coordinator=coord,
        )
        == "RUNNING"
    )

    zombie_running = SyncState(
        target_key="515220.SSE",
        data_type="DAILY_QUOTE",
        provider="akshare",
        status="RUNNING",
        last_attempt_at=now - timedelta(seconds=181),
    )
    assert (
        evaluate_daily_sync_need(
            "515220.SSE",
            latest_quote_date=lagged_date,
            latest_market_date=market_date,
            state=zombie_running,
            now=now,
            coordinator=coord,
        )
        == "SHOULD_SYNC"
    )


def test_manual_full_refresh_recalibrates_etf_adj_and_split_ttm_yield() -> None:
    """校验按需 full_refresh 全量重刷：原地覆写修复旧 ETF 复权因子与送转股息率，不删旧行。"""
    from app.modules.financials.models import Dividend

    session_factory = create_sqlite_test_session_factory()
    mock_ak = _SyncMockAKShare()
    provider = _make_provider(mock_ak)

    with session_factory() as db:
        sync_asset_list(db, provider)
        # 写入历史旧 ETF 污染行（含水位已至今日，常规增量会跳过）及跨送转旧股息率行
        db.add_all(
            [
                DailyQuote(
                    asset_id="510300.SSE",
                    trade_date=date(2026, 3, 2),
                    close=Decimal("3.8000"),
                    adj_factor=Decimal("28.500000"),
                    dividend_yield=Decimal("0.025000"),
                ),
                SyncState(
                    target_key="510300.SSE",
                    data_type="DAILY_QUOTE",
                    provider="akshare",
                    watermark_date=date.today(),
                    status="SUCCESS",
                    retry_count=0,
                ),
                DailyQuote(
                    asset_id="600519.SSE",
                    trade_date=date(2025, 10, 1),
                    close=Decimal("10.0000"),
                    dividend_yield=Decimal("0.100000"),
                ),
                Dividend(
                    asset_id="600519.SSE",
                    ex_dividend_date=date(2025, 6, 1),
                    event_type="CASH",
                    cash_dividend_per_share=Decimal("1.000000"),
                    provider="cninfo",
                ),
                Dividend(
                    asset_id="600519.SSE",
                    ex_dividend_date=date(2025, 9, 1),
                    event_type="BONUS",
                    transfer_share_per_10=Decimal("10.0000"),
                    provider="cninfo",
                ),
            ]
        )
        db.commit()

    # 按需执行 full_refresh=True：跳过水位过滤，原地覆写修正并保留不相关列
    result = sync_watched_pool(
        session_factory,
        provider,
        asset_ids=["510300.SSE", "600519.SSE"],
        full_refresh=True,
    )
    assert result["synced_assets"] == 2
    assert result["skipped_watermark"] == 0

    with session_factory() as db:
        # 旧 ETF 历史行未被删除，既有 dividend_yield 保留，且复权因子已覆写校准
        etf_old = db.get(DailyQuote, ("510300.SSE", date(2026, 3, 2)))
        assert etf_old is not None
        assert etf_old.dividend_yield == Decimal("0.025000")

        # 含送转股股票历史 TTM 股息率按股本稀释系数重算为 5%（原错误值 10%）
        fixed_quote = db.get(DailyQuote, ("600519.SSE", date(2025, 10, 1)))
        assert fixed_quote is not None
        assert fixed_quote.dividend_yield == Decimal("0.050000")
