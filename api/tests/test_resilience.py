"""域名级熔断器、L1 微重试、L2 退避与结构化可观测日志离线单元测试。"""

from __future__ import annotations

import json
import logging

import pytest

from app.core.exceptions import NotFoundError
from app.core.logging import setup_logging
from app.core.resilience import (
    DOMAIN_INITIAL_COOLDOWNS,
    MAX_COOLDOWN_SEC,
    BreakerRegistry,
    UpstreamError,
    classify_upstream_exception,
    compute_l2_backoff_seconds,
)


class _FakeClock:
    def __init__(self, initial: float = 1000.0) -> None:
        self.now = initial

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


def test_exception_classification_and_l2_backoff_curve() -> None:
    """校验 4 类上游异常精准分类与 L2 任务指数退避曲线。"""
    assert classify_upstream_exception(TimeoutError("read timed out"), domain="sina").category == (
        "TRANSIENT"
    )
    assert classify_upstream_exception(
        RuntimeError("HTTP 429 Too Many Requests"), domain="em_push2"
    ).category == ("RATE_LIMITED")
    assert classify_upstream_exception(
        RuntimeError("403 Forbidden by WAF"), domain="tx"
    ).category == ("UPSTREAM_REJECT")
    assert classify_upstream_exception(
        ValueError("symbol not found"), domain="csindex"
    ).category == ("INVALID_TARGET")

    assert compute_l2_backoff_seconds(0) == 0
    assert compute_l2_backoff_seconds(1) == 300
    assert compute_l2_backoff_seconds(2) == 900
    assert compute_l2_backoff_seconds(3) == 3600
    assert compute_l2_backoff_seconds(4) == 21600
    assert compute_l2_backoff_seconds(9) == 21600


def test_l1_transient_retries_and_invalid_target_isolation() -> None:
    """瞬时故障执行 1.5s->3.0s 微重试并在第 3 次成功；INVALID_TARGET 不重试也不计入熔断。"""
    clock = _FakeClock()
    sleeps: list[float] = []
    registry = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=sleeps.append,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )

    attempts = 0

    def _flaky_op() -> list[dict[str, int]]:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise TimeoutError("socket timeout")
        return [{"close": 10}, {"close": 11}]

    res = registry.execute("sina", _flaky_op, data_type="daily_stock", asset_id="600519.SSE")
    assert len(res) == 2
    assert attempts == 3
    assert sleeps == [1.5, 3.0]

    for _ in range(6):
        with pytest.raises(UpstreamError) as exc_info:
            registry.execute("sina", lambda: (_ for _ in ()).throw(ValueError("symbol not found")))
        assert exc_info.value.category == "INVALID_TARGET"

    sina_state = next(s for s in registry.get_all_states() if s["domain"] == "sina")
    assert sina_state["state"] == "CLOSED"
    assert sina_state["consecutive_failures"] == 0


def test_breaker_lifecycle_half_open_backoff_and_manual_reset() -> None:
    """验证 5 次失败熔断、HALF_OPEN 探测翻倍封顶至 3600s、成功恢复与手工重置。"""
    clock = _FakeClock()
    registry = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )

    assert len(registry.get_all_states()) == len(DOMAIN_INITIAL_COOLDOWNS)

    for _ in range(5):
        with pytest.raises(UpstreamError):
            registry.execute(
                "tx",
                lambda: (_ for _ in ()).throw(UpstreamError("UPSTREAM_REJECT", "tx", "waf reject")),
            )

    tx_state = next(s for s in registry.get_all_states() if s["domain"] == "tx")
    assert tx_state["state"] == "OPEN"
    assert tx_state["cooldown_remaining_sec"] == 300

    with pytest.raises(UpstreamError) as fail_fast:
        registry.execute("tx", lambda: "should not run")
    assert fail_fast.value.category == "RATE_LIMITED"

    expected_cooldowns = [600, 1200, 2400, MAX_COOLDOWN_SEC, MAX_COOLDOWN_SEC]
    current_cooldown = 300
    for next_cd in expected_cooldowns:
        clock.advance(current_cooldown)
        with pytest.raises(UpstreamError):
            registry.execute(
                "tx",
                lambda: (_ for _ in ()).throw(UpstreamError("TRANSIENT", "tx", "probe failed")),
            )
        snap = registry.get_breaker("tx").snapshot()
        assert snap.state == "OPEN"
        assert snap.cooldown_remaining_sec == next_cd
        current_cooldown = next_cd

    clock.advance(MAX_COOLDOWN_SEC)
    assert registry.execute("tx", lambda: "recovered") == "recovered"
    recovered = registry.get_breaker("tx").snapshot()
    assert recovered.state == "CLOSED"
    assert recovered.consecutive_failures == 0

    with pytest.raises(UpstreamError):
        registry.execute(
            "em_push2",
            lambda: (_ for _ in ()).throw(UpstreamError("RATE_LIMITED", "em_push2", "http 429")),
        )
    assert registry.get_breaker("em_push2").snapshot().state == "OPEN"
    reset_snap = registry.reset_domain("em_push2")
    assert reset_snap["state"] == "CLOSED"
    assert reset_snap["cooldown_remaining_sec"] == 0

    with pytest.raises(NotFoundError) as not_found:
        registry.reset_domain("unknown_domain")
    assert not_found.value.error_code == "BREAKER_DOMAIN_NOT_FOUND"


def test_resilience_emits_required_structured_events(tmp_path) -> None:
    """确认重试、正常调用与熔断状态迁移均输出约定字段的 JSONL 日志。"""
    setup_logging(log_dir=tmp_path, log_level="INFO")
    clock = _FakeClock()
    registry = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )

    calls = 0

    def _retry_once() -> list[int]:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise TimeoutError("transient timeout")
        return [1, 2, 3]

    registry.execute("csindex", _retry_once, data_type="daily_index", asset_id="000300.SSE")
    with pytest.raises(UpstreamError):
        registry.execute(
            "legulegu",
            lambda: (_ for _ in ()).throw(UpstreamError("RATE_LIMITED", "legulegu", "429")),
            data_type="valuation",
            asset_id="600519.SSE",
        )

    for handler in logging.getLogger("app").handlers:
        handler.flush()

    records = [
        json.loads(line)
        for line in (tmp_path / "app.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    setup_logging(enable_file_handlers=False)
    events = {r["event"]: r for r in records}
    assert events["provider.retry"]["fields"]["attempt"] == 1
    assert events["provider.retry"]["fields"]["error_class"] == "TRANSIENT"
    assert events["provider.call"]["fields"]["rows"] == 3
    assert events["breaker.transition"]["fields"]["to_state"] == "OPEN"
    assert events["breaker.transition"]["fields"]["domain"] == "legulegu"


def test_contract_exceptions_classified_as_invalid_target_without_retry() -> None:
    """AttributeError/TypeError 等接口契约异常不走 L1 重试，也不增加熔断失败计数。"""
    clock = _FakeClock()
    registry = BreakerRegistry(
        clock_fn=clock,
        sleep_fn=lambda _s: None,
        jitter_fn=lambda _a, _b: 0.0,
        apply_request_jitter=False,
    )
    attempts = 0

    def _missing_attr() -> None:
        nonlocal attempts
        attempts += 1
        raise AttributeError("stock_zh_a_daily renamed")

    with pytest.raises(UpstreamError) as exc_info:
        registry.execute("sina", _missing_attr, data_type="daily_stock")

    assert exc_info.value.category == "INVALID_TARGET"
    assert attempts == 1
    snap = registry.get_breaker("sina").snapshot()
    assert snap.consecutive_failures == 0
    assert snap.state == "CLOSED"


def test_domain_concurrency_differentiation_parallel_sina_serial_em() -> None:
    """验证 sina 支持并发上限 > 1 并行执行，而高危域名 em_push2 严格保持串行互斥。"""
    import threading
    import time

    registry = BreakerRegistry(apply_request_jitter=False)
    assert registry.get_breaker("sina").max_concurrency >= 2
    assert registry.get_breaker("em_push2").max_concurrency == 1

    # 2 个 sina 请求通过 Barrier 验证同时进入执行窗口（证明未串行互斥）
    barrier = threading.Barrier(2, timeout=1.5)
    errors: list[Exception] = []

    def _sina_worker() -> None:
        try:
            registry.execute("sina", lambda: barrier.wait(), data_type="intraday")
        except Exception as exc:  # noqa: BLE001
            errors.append(exc)

    threads = [threading.Thread(target=_sina_worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=3)
    assert not errors

    # em_push2 并发最大同时在飞数必须严格为 1
    active = 0
    max_active = 0
    lock = threading.Lock()

    def _em_worker() -> None:
        nonlocal active, max_active
        with lock:
            active += 1
            max_active = max(max_active, active)
        time.sleep(0.03)
        with lock:
            active -= 1

    em_threads = [
        threading.Thread(target=lambda: registry.execute("em_push2", _em_worker)) for _ in range(3)
    ]
    for t in em_threads:
        t.start()
    for t in em_threads:
        t.join(timeout=3)
    assert max_active == 1


def test_singleflight_instant_completion_no_deadlock() -> None:
    """校验 SingleflightCoordinator 在任务微秒级瞬时完成时不会触发 done_callback 重入锁死锁。"""
    from app.modules.sync.executor import SingleflightCoordinator

    coordinator = SingleflightCoordinator(max_workers=4, heavy_workers=2)
    for idx in range(50):
        ok = coordinator.submit_and_wait((f"k_{idx}", "INTRADAY"), lambda: "ok", timeout_sec=2.0)
        assert ok is True
