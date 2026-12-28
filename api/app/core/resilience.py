"""外部数据源域名级熔断器、L1 微重试与 L2 任务退避策略基建。"""

from __future__ import annotations

import logging
import math
import random
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal, TypeVar

from app.core.exceptions import NotFoundError
from app.core.logging import log_event

logger = logging.getLogger("app.resilience")

T = TypeVar("T")

ErrorCategory = Literal["TRANSIENT", "RATE_LIMITED", "UPSTREAM_REJECT", "INVALID_TARGET"]
BreakerStateEnum = Literal["CLOSED", "OPEN", "HALF_OPEN"]

DOMAIN_INITIAL_COOLDOWNS: dict[str, int] = {
    "sina": 600,
    "em_push2": 900,
    "em_datacenter": 300,
    "em_f10": 300,
    "ths": 600,
    "cninfo": 300,
    "tx": 300,
    "csindex": 300,
    "cls": 180,
    "legulegu": 300,
}

DOMAIN_CONCURRENCY_LIMITS: dict[str, int] = {
    "sina": 4,
    "tx": 3,
    "cls": 3,
    "legulegu": 2,
    "em_datacenter": 2,
    "em_f10": 3,
    "cninfo": 2,
    "csindex": 2,
    "ths": 1,
    "em_push2": 1,
}

DOMAIN_PACING_RANGES: dict[str, tuple[float, float]] = {
    "sina": (0.12, 0.30),
    "tx": (0.15, 0.35),
    "cls": (0.15, 0.30),
    "legulegu": (0.20, 0.45),
    "em_datacenter": (0.30, 0.60),
    "em_f10": (0.15, 0.30),
    "cninfo": (0.30, 0.60),
    "csindex": (0.30, 0.60),
    "ths": (0.80, 1.40),
    "em_push2": (0.80, 1.50),
}

MAX_COOLDOWN_SEC = 3600
CONSECUTIVE_FAILURE_THRESHOLD = 5
L1_RETRY_BASE_DELAYS: tuple[float, ...] = (1.5, 3.0)
L1_RETRY_JITTER_RANGE: tuple[float, float] = (0.0, 0.5)
REQUEST_PACING_JITTER_RANGE: tuple[float, float] = (0.8, 1.5)
L2_BACKOFF_STEPS_SEC: tuple[int, ...] = (300, 900, 3600, 21600)


class UpstreamError(Exception):
    """封装带有 4 类故障分类与域名的上游异常。"""

    def __init__(
        self,
        category: ErrorCategory,
        domain: str,
        message: str,
        *,
        status_code: int | None = None,
    ) -> None:
        super().__init__(message)
        self.category: ErrorCategory = category
        self.domain = domain
        self.message = message
        self.status_code = status_code


def compute_l2_backoff_seconds(failure_count: int) -> int:
    """按 L2 任务失败次数返回退避秒数（5m -> 15m -> 1h -> 6h）。"""
    if failure_count <= 0:
        return 0
    idx = min(failure_count - 1, len(L2_BACKOFF_STEPS_SEC) - 1)
    return L2_BACKOFF_STEPS_SEC[idx]


def _extract_status_code(exc: Exception) -> int | None:
    """尝试从异常对象或其 response 属性提取 HTTP 状态码。"""
    status = getattr(exc, "status_code", None)
    if isinstance(status, int):
        return status
    response = getattr(exc, "response", None)
    resp_status = getattr(response, "status_code", None)
    if isinstance(resp_status, int):
        return resp_status
    return None


def classify_upstream_exception(exc: Exception, *, domain: str) -> UpstreamError:
    """将任意底层异常分类为 4 类标准上游异常。"""
    if isinstance(exc, UpstreamError):
        return exc

    status_code = _extract_status_code(exc)
    msg = str(exc).strip() or exc.__class__.__name__
    lower_msg = msg.lower()

    if status_code in (429, 418) or any(
        kw in lower_msg for kw in ("429", "too many requests", "rate limit", "限流", "频繁")
    ):
        return UpstreamError("RATE_LIMITED", domain, msg, status_code=status_code)

    if status_code in (401, 403) or any(
        kw in lower_msg
        for kw in ("403", "forbidden", "captcha", "waf", "blocked", "reject", "拒绝")
    ):
        return UpstreamError("UPSTREAM_REJECT", domain, msg, status_code=status_code)

    if status_code in (400, 404, 422) or any(
        kw in lower_msg
        for kw in ("not found", "invalid", "不存在", "非法", "代码错误", "unknown symbol")
    ):
        return UpstreamError("INVALID_TARGET", domain, msg, status_code=status_code)

    if isinstance(exc, (AttributeError, TypeError, KeyError, NameError)):
        return UpstreamError("INVALID_TARGET", domain, msg, status_code=status_code)

    if isinstance(exc, (TimeoutError, ConnectionError)) or status_code in (500, 502, 503, 504):
        return UpstreamError("TRANSIENT", domain, msg, status_code=status_code)

    if isinstance(exc, ValueError) and ("empty" in lower_msg or "symbol" in lower_msg):
        return UpstreamError("INVALID_TARGET", domain, msg, status_code=status_code)

    return UpstreamError("TRANSIENT", domain, msg, status_code=status_code)


def _count_rows(result: Any) -> int:
    """估算单次上游调用返回的数据行数用于可观测打点。"""
    if result is None:
        return 0
    if isinstance(result, (list, tuple, set)):
        return len(result)
    if hasattr(result, "shape") and isinstance(getattr(result, "shape", None), tuple):
        shape = result.shape
        if shape and isinstance(shape[0], int):
            return shape[0]
    return 1


@dataclass(slots=True)
class BreakerSnapshot:
    """域名熔断器运行态快照。"""

    domain: str
    state: BreakerStateEnum
    consecutive_failures: int
    cooldown_remaining_sec: int


class DomainCircuitBreaker:
    """按域名容忍度差异化并发限流、令牌桶错峰节流、L1 微重试与三态熔断器。"""

    def __init__(
        self,
        domain: str,
        initial_cooldown_sec: int,
        *,
        max_concurrency: int | None = None,
        pacing_range: tuple[float, float] | None = None,
        clock_fn: Callable[[], float] = time.monotonic,
        sleep_fn: Callable[[float], None] = time.sleep,
        jitter_fn: Callable[[float, float], float] | None = None,
        apply_request_jitter: bool = True,
    ) -> None:
        self.domain = domain
        self.initial_cooldown_sec = initial_cooldown_sec
        self.current_cooldown_sec = initial_cooldown_sec
        resolved_concurrency = (
            max_concurrency
            if max_concurrency is not None
            else DOMAIN_CONCURRENCY_LIMITS.get(domain, 1)
        )
        self.max_concurrency = max(1, resolved_concurrency)
        self.pacing_range = (
            pacing_range
            if pacing_range is not None
            else DOMAIN_PACING_RANGES.get(domain, REQUEST_PACING_JITTER_RANGE)
        )
        self.state: BreakerStateEnum = "CLOSED"
        self.consecutive_failures = 0
        self._opened_at: float | None = None
        self._half_open_probe_in_flight = False
        self._has_completed_first_call = False
        self._next_dispatch_at = 0.0
        self._exec_sem = threading.BoundedSemaphore(self.max_concurrency)
        self._pacing_lock = threading.Lock()
        self._state_lock = threading.RLock()
        self._clock_fn = clock_fn
        self._sleep_fn = sleep_fn
        self._jitter_fn = jitter_fn or random.uniform
        self._apply_request_jitter = apply_request_jitter

    def _transition(self, to_state: BreakerStateEnum, *, cooldown_sec: int, reason: str) -> None:
        from_state = self.state
        if from_state == to_state and to_state != "OPEN":
            return
        self.state = to_state
        log_event(
            logger,
            logging.WARNING if to_state == "OPEN" else logging.INFO,
            "breaker.transition",
            f"熔断器状态流转 {self.domain}: {from_state} -> {to_state}",
            domain=self.domain,
            from_state=from_state,
            to_state=to_state,
            cooldown_sec=cooldown_sec,
            reason=reason,
        )

    def _compute_cooldown_remaining_locked(self, now: float) -> int:
        if self.state != "OPEN" or self._opened_at is None:
            return 0
        remaining = (self._opened_at + self.current_cooldown_sec) - now
        return max(0, int(math.ceil(remaining))) if remaining > 0 else 0

    def snapshot(self) -> BreakerSnapshot:
        """返回线程安全的熔断器当前状态快照（不阻塞于进行中的外部请求）。"""
        with self._state_lock:
            now = self._clock_fn()
            return BreakerSnapshot(
                domain=self.domain,
                state=self.state,
                consecutive_failures=self.consecutive_failures,
                cooldown_remaining_sec=self._compute_cooldown_remaining_locked(now),
            )

    def reset(self, *, reason: str = "manual_reset") -> BreakerSnapshot:
        """手工重置熔断器至 CLOSED 并恢复初始冷却窗口。"""
        with self._state_lock:
            prev = self.state
            self.consecutive_failures = 0
            self.current_cooldown_sec = self.initial_cooldown_sec
            self._opened_at = None
            self._half_open_probe_in_flight = False
            if prev != "CLOSED":
                self._transition("CLOSED", cooldown_sec=0, reason=reason)
            return BreakerSnapshot(
                domain=self.domain,
                state=self.state,
                consecutive_failures=self.consecutive_failures,
                cooldown_remaining_sec=0,
            )

    def _prepare_gate_locked(self) -> bool:
        """校验当前请求是否允许进入；返回本次是否为 HALF_OPEN 探测请求。"""
        now = self._clock_fn()
        if self.state == "OPEN":
            remaining = self._compute_cooldown_remaining_locked(now)
            if remaining > 0:
                raise UpstreamError(
                    "RATE_LIMITED",
                    self.domain,
                    f"域名 {self.domain} 处于 OPEN 熔断状态，剩余冷却 {remaining}s",
                )
            self._transition("HALF_OPEN", cooldown_sec=0, reason="cooldown_elapsed")
            self._half_open_probe_in_flight = True
            return True

        if self.state == "HALF_OPEN":
            if self._half_open_probe_in_flight:
                raise UpstreamError(
                    "RATE_LIMITED",
                    self.domain,
                    f"域名 {self.domain} 正在执行 HALF_OPEN 探测，拒绝并发探测",
                )
            self._half_open_probe_in_flight = True
            return True

        return False

    def _apply_pacing(self) -> None:
        """按域名令牌桶错峰发车（仅首次免等，并在锁外睡眠避免阻塞其他并发槽）。"""
        wait_sec = 0.0
        with self._pacing_lock:
            now = self._clock_fn()
            if not self._has_completed_first_call:
                self._has_completed_first_call = True
                self._next_dispatch_at = now
                return
            if self._apply_request_jitter:
                delay = max(0.0, self._jitter_fn(*self.pacing_range))
                slot = max(now, self._next_dispatch_at) + delay
                self._next_dispatch_at = slot
                wait_sec = max(0.0, slot - now)
        if wait_sec > 0:
            self._sleep_fn(wait_sec)

    def _handle_success_locked(self, *, is_probe: bool) -> None:
        self.consecutive_failures = 0
        self.current_cooldown_sec = self.initial_cooldown_sec
        self._opened_at = None
        if is_probe:
            self._half_open_probe_in_flight = False
            self._transition("CLOSED", cooldown_sec=0, reason="half_open_probe_succeeded")

    def _handle_failure_locked(self, err: UpstreamError, *, is_probe: bool) -> None:
        if is_probe:
            self._half_open_probe_in_flight = False

        if err.category == "INVALID_TARGET":
            return

        now = self._clock_fn()
        if is_probe:
            next_cooldown = min(self.current_cooldown_sec * 2, MAX_COOLDOWN_SEC)
            self.current_cooldown_sec = next_cooldown
            self._opened_at = now
            self.consecutive_failures += 1
            self._transition(
                "OPEN",
                cooldown_sec=next_cooldown,
                reason=f"half_open_probe_failed:{err.category}",
            )
            return

        if err.category == "RATE_LIMITED":
            self.consecutive_failures += 1
            self._opened_at = now
            self._transition(
                "OPEN",
                cooldown_sec=self.current_cooldown_sec,
                reason="rate_limited_trip",
            )
            return

        self.consecutive_failures += 1
        if self.consecutive_failures >= CONSECUTIVE_FAILURE_THRESHOLD:
            self._opened_at = now
            self._transition(
                "OPEN",
                cooldown_sec=self.current_cooldown_sec,
                reason=f"consecutive_failures_{self.consecutive_failures}",
            )

    def execute(
        self,
        operation: Callable[[], T],
        *,
        provider: str = "akshare",
        data_type: str = "",
        asset_id: str = "",
    ) -> T:
        """在域名串行锁保护下执行一次受熔断与 L1 微重试守卫的上游请求。"""
        with self._state_lock:
            if self.state == "OPEN":
                remaining = self._compute_cooldown_remaining_locked(self._clock_fn())
                if remaining > 0:
                    raise UpstreamError(
                        "RATE_LIMITED",
                        self.domain,
                        f"域名 {self.domain} 处于 OPEN 熔断状态，剩余冷却 {remaining}s",
                    )

        with self._exec_sem:
            with self._state_lock:
                is_probe = self._prepare_gate_locked()
            self._apply_pacing()

            max_attempts = 1 if is_probe else 1 + len(L1_RETRY_BASE_DELAYS)
            last_error: UpstreamError | None = None

            for attempt_idx in range(max_attempts):
                started_at = self._clock_fn()
                try:
                    result = operation()
                except Exception as exc:  # noqa: BLE001
                    err = classify_upstream_exception(exc, domain=self.domain)
                    last_error = err

                    can_retry = (
                        not is_probe
                        and err.category == "TRANSIENT"
                        and attempt_idx < len(L1_RETRY_BASE_DELAYS)
                    )
                    if can_retry:
                        retry_num = attempt_idx + 1
                        log_event(
                            logger,
                            logging.WARNING,
                            "provider.retry",
                            f"上游瞬时故障触发 L1 重试 #{retry_num}",
                            provider=provider,
                            domain=self.domain,
                            data_type=data_type,
                            asset_id=asset_id,
                            attempt=retry_num,
                            error_class=err.category,
                        )
                        delay = L1_RETRY_BASE_DELAYS[attempt_idx] + self._jitter_fn(
                            *L1_RETRY_JITTER_RANGE
                        )
                        if delay > 0:
                            self._sleep_fn(delay)
                        continue

                    with self._state_lock:
                        self._handle_failure_locked(err, is_probe=is_probe)
                    raise err from exc

                elapsed_ms = max(0, int((self._clock_fn() - started_at) * 1000))
                with self._state_lock:
                    self._handle_success_locked(is_probe=is_probe)
                log_event(
                    logger,
                    logging.INFO,
                    "provider.call",
                    f"完成上游调用 {provider}/{self.domain}",
                    provider=provider,
                    domain=self.domain,
                    data_type=data_type,
                    asset_id=asset_id,
                    rows=_count_rows(result),
                    elapsed_ms=elapsed_ms,
                )
                return result

            if last_error is not None:
                with self._state_lock:
                    self._handle_failure_locked(last_error, is_probe=is_probe)
                raise last_error
            raise RuntimeError("unreachable execute state")


class BreakerRegistry:
    """统一管理 6 个外部源域名的熔断器注册表。"""

    def __init__(
        self,
        *,
        domain_cooldowns: dict[str, int] | None = None,
        clock_fn: Callable[[], float] = time.monotonic,
        sleep_fn: Callable[[float], None] = time.sleep,
        jitter_fn: Callable[[float, float], float] | None = None,
        apply_request_jitter: bool = True,
    ) -> None:
        cooldowns = domain_cooldowns or DOMAIN_INITIAL_COOLDOWNS
        self._breakers: dict[str, DomainCircuitBreaker] = {
            domain: DomainCircuitBreaker(
                domain,
                sec,
                clock_fn=clock_fn,
                sleep_fn=sleep_fn,
                jitter_fn=jitter_fn,
                apply_request_jitter=apply_request_jitter,
            )
            for domain, sec in cooldowns.items()
        }

    def get_breaker(self, domain: str) -> DomainCircuitBreaker:
        """按域名获取熔断器实例，不存在则抛出统一 404 错误。"""
        breaker = self._breakers.get(domain)
        if breaker is None:
            raise NotFoundError(
                "BREAKER_DOMAIN_NOT_FOUND",
                f"未知的外部源域名：{domain}",
                detail={"domain": domain, "known_domains": list(self._breakers.keys())},
            )
        return breaker

    def execute(
        self,
        domain: str,
        operation: Callable[[], T],
        *,
        provider: str = "akshare",
        data_type: str = "",
        asset_id: str = "",
    ) -> T:
        """路由到对应域名熔断器并执行调用。"""
        breaker = self.get_breaker(domain)
        return breaker.execute(
            operation,
            provider=provider,
            data_type=data_type,
            asset_id=asset_id,
        )

    def reset_domain(self, domain: str, *, reason: str = "manual_reset") -> dict[str, Any]:
        """手工重置指定域名熔断器状态并返回契约化状态字典。"""
        snap = self.get_breaker(domain).reset(reason=reason)
        return {
            "domain": snap.domain,
            "state": snap.state,
            "consecutive_failures": snap.consecutive_failures,
            "cooldown_remaining_sec": snap.cooldown_remaining_sec,
        }

    def get_all_states(self) -> list[dict[str, Any]]:
        """列出所有已知域名的熔断运行态（供系统运维面板查询）。"""
        states: list[dict[str, Any]] = []
        for breaker in self._breakers.values():
            snap = breaker.snapshot()
            states.append(
                {
                    "domain": snap.domain,
                    "state": snap.state,
                    "consecutive_failures": snap.consecutive_failures,
                    "cooldown_remaining_sec": snap.cooldown_remaining_sec,
                }
            )
        return states


breaker_registry = BreakerRegistry()
