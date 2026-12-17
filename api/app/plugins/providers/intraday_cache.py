"""分时走势与交易时段感知内存 TTL 缓存（盘中 25s，盘后/休市自动延长免重复爬取）。"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone, tzinfo
from datetime import time as dt_time
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _get_cn_tz() -> tzinfo:
    try:
        return ZoneInfo("Asia/Shanghai")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=8))


_CN_TZ = _get_cn_tz()
_NON_TRADING_TTL_SEC = 6 * 3600


def compute_cn_market_intraday_ttl(now: datetime | None = None) -> int:
    """按 A 股交易时段计算分时缓存 TTL：盘中 25s，午休至开盘，盘后/周末延长至 6 小时。"""
    current_utc = now if now is not None else datetime.now(UTC)
    if current_utc.tzinfo is None:
        current_utc = current_utc.replace(tzinfo=UTC)
    local_dt = current_utc.astimezone(_CN_TZ)

    # 周末全天休市
    if local_dt.weekday() >= 5:
        return _NON_TRADING_TTL_SEC

    t = local_dt.time()
    morning_open = dt_time(9, 15)
    morning_close = dt_time(11, 35)
    afternoon_open = dt_time(12, 55)
    afternoon_close = dt_time(15, 5)

    # 上午与下午盘中连续竞价窗口：保持 25s 强实时（严格小于前端 30s 轮询周期以避免错峰双倍延迟）
    if (morning_open <= t <= morning_close) or (afternoon_open <= t <= afternoon_close):
        return 25

    # 午间休市：缓存直达下午 12:55 盘前开盘
    if morning_close < t < afternoon_open:
        target = local_dt.replace(hour=12, minute=55, second=0, microsecond=0)
        return max(25, int((target - local_dt).total_seconds()))

    # 早盘开盘前：缓存至 09:15（上限 6 小时）
    if t < morning_open:
        target = local_dt.replace(hour=9, minute=15, second=0, microsecond=0)
        return min(_NON_TRADING_TTL_SEC, max(25, int((target - local_dt).total_seconds())))

    # 收盘后：分时已定格，延长缓存 6 小时
    return _NON_TRADING_TTL_SEC


@dataclass(frozen=True, slots=True)
class _CacheEntry:
    expires_at: float
    items: tuple[dict[str, Any], ...]


class IntradayCache:
    """线程安全的分钟级分时序列短期内存缓存。"""

    def __init__(
        self,
        *,
        default_ttl_sec: int = 60,
        clock_fn: Callable[[], float] = time.monotonic,
        ttl_resolver: Callable[[], int] | None = None,
    ) -> None:
        self.default_ttl_sec = default_ttl_sec
        self._clock_fn = clock_fn
        self._ttl_resolver = ttl_resolver
        self._lock = threading.RLock()
        self._store: dict[str, _CacheEntry] = {}

    def get(self, key: str) -> list[dict[str, Any]] | None:
        """命中未过期的分时缓存则返回副本列表，否则清理过期键并返回 None。"""
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            if self._clock_fn() >= entry.expires_at:
                self._store.pop(key, None)
                return None
            return [dict(item) for item in entry.items]

    def set(
        self,
        key: str,
        items: Sequence[Mapping[str, Any]],
        *,
        ttl_sec: int | None = None,
    ) -> list[dict[str, Any]]:
        """写入分时快照缓存并返回标准化副本。"""
        if ttl_sec is not None:
            ttl = max(1, ttl_sec)
        elif self._ttl_resolver is not None:
            ttl = max(1, self._ttl_resolver())
        else:
            ttl = self.default_ttl_sec
        copied = tuple(dict(item) for item in items)
        with self._lock:
            self._store[key] = _CacheEntry(
                expires_at=self._clock_fn() + ttl,
                items=copied,
            )
        return [dict(item) for item in copied]

    def invalidate(self, key: str) -> None:
        """主动失效指定标的的分时缓存。"""
        with self._lock:
            self._store.pop(key, None)

    def clear(self) -> None:
        """清空全部内存分时缓存。"""
        with self._lock:
            self._store.clear()


intraday_cache = IntradayCache(ttl_resolver=compute_cn_market_intraday_ttl)
