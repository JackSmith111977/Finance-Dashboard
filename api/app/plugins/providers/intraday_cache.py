"""分时走势 60 秒内存 TTL 缓存（免落库高频轮询缓冲）。"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any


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
    ) -> None:
        self.default_ttl_sec = default_ttl_sec
        self._clock_fn = clock_fn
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
        ttl = self.default_ttl_sec if ttl_sec is None else max(1, ttl_sec)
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


intraday_cache = IntradayCache()
