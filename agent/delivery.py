"""Retry timing and rejection details shared by the agent's batch deliveries."""

import threading
from collections.abc import Callable


BATCH_BACKOFF_BASE_SECONDS = 30.0
BATCH_BACKOFF_MAX_SECONDS = 600.0
MAX_LOGGED_DROPS = 5


class BatchBackoff:
    def __init__(self, time_fn: Callable[[], float]) -> None:
        self._time_fn = time_fn
        self._lock = threading.Lock()
        self._consecutive_failures = 0
        self._backoff_until = 0.0

    @property
    def remaining(self) -> float:
        with self._lock:
            return max(0.0, self._backoff_until - self._time_fn())

    def reset(self) -> None:
        with self._lock:
            self._consecutive_failures = 0
            self._backoff_until = 0.0

    def record_failure(self) -> float:
        with self._lock:
            self._consecutive_failures += 1
            # The exponent is capped: after about a week of failures (a server
            # that never learns SNMP, say) 2 ** n no longer fits a float.
            delay = min(
                BATCH_BACKOFF_BASE_SECONDS * (2 ** min(self._consecutive_failures - 1, 16)),
                BATCH_BACKOFF_MAX_SECONDS,
            )
            self._backoff_until = self._time_fn() + delay
            return delay


def rejection_detail(reason: str) -> str:
    return "".join(ch if ch.isprintable() else " " for ch in reason)[:200] or "-"
