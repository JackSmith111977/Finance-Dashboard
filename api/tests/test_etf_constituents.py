"""v0.1.3 ETF 实时字段解析与 ETF/指数成分股穿透分析单元测试。"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from pytest import CaptureFixture
from sqlalchemy import select

from app.core.database import Base
from app.core.resilience import BreakerRegistry
from app.modules.assets.constituents import get_asset_constituents
from app.modules.assets.models import Asset
from app.modules.market.models import AssetConstituent
from app.plugins.providers.akshare_provider import AKShareProvider
from app.plugins.providers.intraday_cache import IntradayCache
from app.plugins.providers.normalizers import parse_tx_realtime_quotes
from tests.asgi_helper import asgi_request
from tests.db_helper import build_test_app_with_db, create_sqlite_test_session


def _build_tx_parts(
    *,
    name: str,
    symbol: str,
    close: str,
    prev_close: str,
    is_etf: bool = False,
    iopv: str = "",
    premium_pct: str = "",
    fund_shares: str = "",
) -> str:
    parts = [""] * 85
    parts[1] = name
    parts[2] = symbol
    parts[3] = close
    parts[4] = prev_close
    parts[5] = prev_close
    parts[6] = "10000"
    parts[30] = "20261216150000"
    parts[33] = close
    parts[34] = prev_close
    parts[37] = "5000"
    if is_etf:
        parts[61] = "ETF"
        parts[72] = fund_shares
        parts[77] = premium_pct
        parts[78] = iopv
    return "~".join(parts)


class _StubAKModule:
    def __init__(self) -> None:
        self.calls: list[str] = []
        self.fail_pcf: bool = False

    def fund_etf_pcf(self, *, symbol: str) -> list[dict[str, Any]]:
        self.calls.append(f"pcf:{symbol}")
        if self.fail_pcf:
            raise ValueError("empty pcf")
        return [
            {
                "基金代码": symbol,
                "交易日期": date.today(),
                "申赎单位": 1000000.0,
                "申赎单位净值": 1000.0,
                "证券代码": "600519",
                "证券简称": "贵州茅台",
                "市场代码": "101",
                "证券数量": 0.4,
                "申购替代金额": 0.0,
            },
            {
                "基金代码": symbol,
                "交易日期": date.today(),
                "申赎单位": 1000000.0,
                "申赎单位净值": 1000.0,
                "证券代码": "000001",
                "证券简称": "平安银行",
                "市场代码": "102",
                "证券数量": 0.0,
                "申购替代金额": 200.0,
            },
        ]

    def fund_portfolio_hold_em(self, *, symbol: str, date: str) -> list[dict[str, Any]]:
        self.calls.append(f"hold:{symbol}:{date}")
        return [
            {
                "股票代码": "300750",
                "股票名称": "宁德时代",
                "占净值比例": 9.5,
                "持股数": 100.0,
                "季度": f"{date}年1季度股票投资明细",
            },
            {
                "股票代码": "600519",
                "股票名称": "贵州茅台",
                "占净值比例": 12.0,
                "持股数": 50.0,
                "季度": f"{date}年3季度股票投资明细",
            },
        ]

    def fund_portfolio_industry_allocation_em(
        self, *, symbol: str, date: str
    ) -> list[dict[str, Any]]:
        self.calls.append(f"ind:{symbol}:{date}")
        return [
            {"行业类别": "制造业", "占净值比例": 60.0, "截止时间": "2026-09-30"},
            {"行业类别": "金融业", "占净值比例": 20.0, "截止时间": "2026-09-30"},
        ]

    def index_stock_cons_weight_csindex(self, *, symbol: str) -> list[dict[str, Any]]:
        self.calls.append(f"csindex:{symbol}")
        return [
            {
                "日期": date.today(),
                "成分券代码": "600519",
                "成分券名称": "贵州茅台",
                "交易所": "上海证券交易所",
                "权重": 4.5,
            }
        ]

    def index_detail_cni(self, *, symbol: str) -> list[dict[str, Any]]:
        self.calls.append(f"cni:{symbol}")
        return [
            {
                "日期": date.today(),
                "样本代码": "300750",
                "样本简称": "宁德时代",
                "所属行业": "电力设备",
                "权重": 18.2,
            }
        ]


def test_parse_tx_realtime_quotes_extracts_etf_fields_and_skips_non_etf() -> None:
    """校验腾讯快照仅针对 ETF 解析 IOPV/折溢价/份额/规模，普通股票保持 None。"""
    etf_payload = _build_tx_parts(
        name="沪深300ETF",
        symbol="510300",
        close="4.000",
        prev_close="3.950",
        is_etf=True,
        iopv="3.980",
        premium_pct="0.50",
        fund_shares="1000000000",
    )
    stock_payload = _build_tx_parts(
        name="贵州茅台",
        symbol="600519",
        close="1500.00",
        prev_close="1490.00",
        is_etf=False,
    )
    raw = f'v_sh510300="{etf_payload}";\nv_sh600519="{stock_payload}";\n'
    parsed = parse_tx_realtime_quotes(
        raw,
        {"sh510300": "510300.SSE", "sh600519": "600519.SSE"},
    )

    etf = parsed["510300.SSE"]
    assert etf["iopv"] == Decimal("3.9800")
    assert etf["premium_rate"] == Decimal("0.005000")
    assert etf["fund_shares"] == Decimal("1000000000.0000")
    assert etf["fund_scale"] == Decimal("4000000000.0000")

    stk = parsed["600519.SSE"]
    assert stk["iopv"] is None
    assert stk["premium_rate"] is None
    assert stk["fund_shares"] is None
    assert stk["fund_scale"] is None


def test_etf_constituents_pcf_cache_fallback_and_contribution() -> None:
    """验证 ETF PCF 权重核算、实时贡献、落库缓存命中与季报重仓降级链路。"""
    db = create_sqlite_test_session()
    try:
        db.add_all(
            [
                Asset(
                    asset_id="510300.SSE",
                    market="CN",
                    exchange="SSE",
                    symbol="510300",
                    name="沪深300ETF",
                    asset_type="ETF",
                    report_template="NONE",
                ),
                Asset(
                    asset_id="600519.SSE",
                    market="CN",
                    exchange="SSE",
                    symbol="600519",
                    name="贵州茅台",
                    asset_type="STOCK",
                    industry_name="食品饮料",
                    report_template="GENERAL",
                ),
                Asset(
                    asset_id="000001.SZSE",
                    market="CN",
                    exchange="SZSE",
                    symbol="000001",
                    name="平安银行",
                    asset_type="STOCK",
                    industry_name="银行",
                    report_template="BANK",
                ),
            ]
        )
        db.commit()

        stub_ak = _StubAKModule()

        def _fake_spot(_url: str) -> str:
            p1 = _build_tx_parts(
                name="贵州茅台", symbol="600519", close="1500.00", prev_close="1000.00"
            )
            p2 = _build_tx_parts(
                name="平安银行", symbol="000001", close="10.00", prev_close="10.00"
            )
            return f'v_sh600519="{p1}";\nv_sz000001="{p2}";\n'

        provider = AKShareProvider(
            breakers=BreakerRegistry(),
            cache=IntradayCache(default_ttl_sec=60),
            akshare_module=stub_ak,
            spot_http_get=_fake_spot,
        )

        # 1. 首次拉取：0.4 * 1500 = 600 -> 600 / 1000 = 0.600000；平安银行替代 200 / 1000 = 0.200000
        resp1 = get_asset_constituents(db, asset_id="510300.SSE", provider=provider)
        assert resp1.source_type == "ETF_PCF"
        assert resp1.total_count == 2
        assert resp1.top_10_weight == Decimal("0.800000")
        assert resp1.items[0].constituent_asset_id == "600519.SSE"
        assert resp1.items[0].weight == Decimal("0.600000")
        # 1500 / 1000 - 1 = +0.50 -> contribution = 0.6 * 0.5 = 0.300000
        assert resp1.items[0].contribution_pct == Decimal("0.300000")
        assert [ind.industry_name for ind in resp1.industry_allocation] == ["制造业", "金融业"]
        assert stub_ak.calls.count("pcf:510300") == 1

        # 2. 二次请求（不强制刷新）：命中数据库缓存，不再重复调 PCF
        resp2 = get_asset_constituents(db, asset_id="510300.SSE", provider=provider)
        assert resp2.total_count == 2
        assert stub_ak.calls.count("pcf:510300") == 1

        # 3. 强制刷新且 PCF 失败：平滑降级到季报重仓，且只取最新季度
        stub_ak.fail_pcf = True
        resp3 = get_asset_constituents(db, asset_id="510300.SSE", refresh=True, provider=provider)
        assert resp3.source_type == "ETF_QUARTERLY"
        assert resp3.total_count == 1
        assert resp3.items[0].symbol == "600519"
        assert resp3.items[0].weight == Decimal("0.120000")
    finally:
        db.close()


def test_index_constituents_routing_and_api_endpoint() -> None:
    """验证 399 系指数走国证、000 系指数走中证，且 HTTP REST 端点契约正常。"""
    db = create_sqlite_test_session()
    try:
        db.add_all(
            [
                Asset(
                    asset_id="000300.SSE",
                    market="CN",
                    exchange="SSE",
                    symbol="000300",
                    name="沪深300",
                    asset_type="INDEX",
                    report_template="NONE",
                ),
                Asset(
                    asset_id="399006.SZSE",
                    market="CN",
                    exchange="SZSE",
                    symbol="399006",
                    name="创业板指",
                    asset_type="INDEX",
                    report_template="NONE",
                ),
                Asset(
                    asset_id="600519.SSE",
                    market="CN",
                    exchange="SSE",
                    symbol="600519",
                    name="贵州茅台",
                    asset_type="STOCK",
                    industry_name="食品饮料",
                    report_template="GENERAL",
                ),
            ]
        )
        db.commit()

        stub_ak = _StubAKModule()
        provider = AKShareProvider(
            breakers=BreakerRegistry(),
            cache=IntradayCache(default_ttl_sec=60),
            akshare_module=stub_ak,
        )

        csi_resp = get_asset_constituents(db, asset_id="000300.SSE", provider=provider)
        assert csi_resp.source_type == "INDEX_WEIGHT"
        assert "csindex:000300" in stub_ak.calls
        assert csi_resp.items[0].constituent_asset_id == "600519.SSE"
        assert csi_resp.items[0].industry_name == "食品饮料"

        cni_resp = get_asset_constituents(db, asset_id="399006.SZSE", provider=provider)
        assert cni_resp.source_type == "INDEX_WEIGHT"
        assert "cni:399006" in stub_ak.calls
        assert cni_resp.items[0].weight == Decimal("0.182000")

        # 验证 HTTP API 路由直接读取已落库数据（零外网）
        stored = list(db.scalars(select(AssetConstituent)).all())
        assert len(stored) == 2

        app = build_test_app_with_db(db)
        http_ok = asgi_request(app, "GET", "/api/v1/assets/399006.SZSE/constituents")
        assert http_ok.status_code == 200
        body = http_ok.json()
        assert body["source_type"] == "INDEX_WEIGHT"
        assert body["total_count"] == 1
        assert body["items"][0]["symbol"] == "300750"

        http_stock = asgi_request(app, "GET", "/api/v1/assets/600519.SSE/constituents")
        assert http_stock.status_code == 200
        assert http_stock.json()["total_count"] == 0

        http_404 = asgi_request(app, "GET", "/api/v1/assets/999999.SSE/constituents")
        assert http_404.status_code == 404
    finally:
        db.close()


def test_asset_constituents_table_and_migration_registered(capsys: CaptureFixture[str]) -> None:
    """确认 market.asset_constituents 已注册元数据且 Alembic 离线升至 head 包含该表 DDL。"""
    assert "market.asset_constituents" in Base.metadata.tables

    # 验证模型时间戳解析与 7 天前旧数据失效判断辅助函数
    from app.modules.assets.constituents import _is_snapshot_fresh

    stale_dt = datetime.now() - timedelta(days=10)
    assert _is_snapshot_fresh("ETF_PCF", date.today() - timedelta(days=2), stale_dt) is False
    assert _is_snapshot_fresh("INDEX_WEIGHT", date.today() - timedelta(days=10), stale_dt) is False

    api_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(api_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(api_dir / "alembic"))
    command.upgrade(cfg, "head", sql=True)
    sql_output = capsys.readouterr().out
    assert "CREATE TABLE market.asset_constituents" in sql_output
