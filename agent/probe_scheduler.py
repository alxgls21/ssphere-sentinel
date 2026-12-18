"""Run network probes on per-target intervals, independent of heartbeats."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from functools import partial
from typing import Any
from uuid import UUID

from agent.scheduler import IntervalScheduler, MAX_IDLE_WAIT_SECONDS as MAX_IDLE_WAIT_SECONDS
from agent.network import build_measurement
from agent.network_config import NetworkTargetConfig
from agent.network_probe import ProbeCancelled, ProbeResult, probe_target

logger = logging.getLogger("sentinel_agent")

DEFAULT_MAX_CONCURRENT_PROBES = 4
MAX_CONCURRENT_PROBES = 16


class ProbeScheduler(IntervalScheduler[NetworkTargetConfig]):
    """Dispatch due probes to a fixed-size worker pool.

    - Each enabled target is probed every ``monitoring_interval_seconds``
      (start to start). A target never has two probes in flight: if a probe
      overruns its interval, the next one starts when it finishes.
    - At most ``max_workers`` probes run concurrently; threads are created
      once by the pool, never per probe.
    - The scheduler thread sleeps until the next due time or a probe
      completion (no busy loop).
    - Results go to ``sink``; failures are logged and never propagate.
    """

    _prefix = "sentinel-probe"
    _schedule_warning = "Network probe scheduling error: %s"
    _shutdown_warning = "%d network probe(s) still running at shutdown"

    def __init__(
        self,
        targets: list[NetworkTargetConfig],
        *,
        sink: Callable[[dict[str, Any]], None],
        probe_fn: Callable[[NetworkTargetConfig], ProbeResult] | None = None,
        max_workers: int = DEFAULT_MAX_CONCURRENT_PROBES,
        time_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        super().__init__(
            [target for target in targets if target.enabled],
            sink,
            max(1, min(max_workers, MAX_CONCURRENT_PROBES)),
            time_fn,
        )
        self._probe_fn = probe_fn or partial(probe_target, stop_event=self._stop)

    @property
    def has_targets(self) -> bool:
        return bool(self._jobs)

    @property
    def target_count(self) -> int:
        """Number of enabled targets this scheduler probes."""
        return len(self._jobs)

    def _job_id(self, target: NetworkTargetConfig) -> UUID:
        return target.id

    def _interval(self, target: NetworkTargetConfig) -> float:
        return target.monitoring_interval_seconds

    def _run_one(self, target: NetworkTargetConfig) -> None:
        if self._stop.is_set():
            return
        try:
            result = self._probe_fn(target)
        except ProbeCancelled:
            return
        except Exception as exc:  # noqa: BLE001 - one target must not affect others
            logger.warning("Network probe failed for target %s: %s", target.id, exc)
            return
        try:
            self._sink(build_measurement(target, result))
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "Network measurement for target %s could not be stored: %s",
                target.id,
                exc,
            )
