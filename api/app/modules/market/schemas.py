"""大盘概览、多周期 K 线与分时走势 REST 契约模型。"""

from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field

from app.core.schemas import DecimalStr, FreshnessMeta
from app.modules.market.helpers import AssetSummaryDTO, DailyQuoteDTO


class MarketBreadthDTO(BaseModel):
    """市场涨平跌家数及情绪温度统计。"""

    up_count: int = 0
    flat_count: int = 0
    down_count: int = 0
    limit_up_count: int = 0
    limit_down_count: int = 0
    activity_pct: DecimalStr | None = None


class MarketOverviewIndexItem(BaseModel):
    """大盘概览单只核心指数行情与分时缩略序列。"""

    asset: AssetSummaryDTO
    quote: DailyQuoteDTO | None = None
    sparkline: list[DecimalStr] = Field(default_factory=list)


class MarketOverviewResponse(BaseModel):
    """大盘概览接口响应结构。"""

    total_amount: DecimalStr = Field(default=...)
    prev_total_amount: DecimalStr | None = None
    amount_delta: DecimalStr | None = None
    amount_delta_pct: DecimalStr | None = None
    breadth: MarketBreadthDTO
    indices: list[MarketOverviewIndexItem] = Field(default_factory=list)
    freshness: FreshnessMeta


class KlineBarItem(BaseModel):
    """多周期复权 K 线单根柱体。"""

    trade_date: date
    open: DecimalStr
    high: DecimalStr
    low: DecimalStr
    close: DecimalStr
    prev_close: DecimalStr | None = None
    change_pct: DecimalStr | None = None
    volume: DecimalStr | None = None
    amount: DecimalStr | None = None
    turnover_rate: DecimalStr | None = None
    pe_ttm: DecimalStr | None = None
    pb: DecimalStr | None = None
    ps_ttm: DecimalStr | None = None
    total_market_cap: DecimalStr | None = None


class AssetKlineResponse(BaseModel):
    """个股/ETF/指数多周期复权 K 线响应结构。"""

    asset_id: str
    period: str
    adjust: str
    bars: list[KlineBarItem] = Field(default_factory=list)
    freshness: FreshnessMeta


class IntradayBarItem(BaseModel):
    """分时走势单根分钟柱。"""

    bar_time: str
    open: DecimalStr
    high: DecimalStr
    low: DecimalStr
    close: DecimalStr
    volume: DecimalStr | None = None
    amount: DecimalStr | None = None
    avg_price: DecimalStr | None = None


class AssetIntradayResponse(BaseModel):
    """分时走势响应结构（含 VWAP 均价黄线）。"""

    asset_id: str
    range: str
    period: int
    prev_close: DecimalStr | None = None
    bars: list[IntradayBarItem] = Field(default_factory=list)
    freshness: FreshnessMeta
