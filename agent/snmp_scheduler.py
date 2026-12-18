"""Run SNMP polls on per-device intervals, independent of heartbeats.

The same pattern as the network probe scheduler, with its own worker pool so
slow SNMP devices can never delay ICMP/TCP probes (or the other way round):

- Each enabled device is polled every ``poll_interval_seconds`` (start to
  start). A device never has two polls in flight: if a poll overruns its
  interval, the next one starts when it finishes, and missed slots are
  skipped rather than run in a burst.
- First polls are spread over the first seconds after start (random jitter,
  a quarter of a second per device, at most 30 s), so a restart does not hit
  every device at once yet a small deployment gets its first data promptly.
- At most ``max_workers`` polls run concurrently; threads are created once by
  the pool, never per poll.
- The scheduler thread sleeps until the next due time or a completion.
- Results go to ``sink``; failures are logged and never propagate.
"""

from __future__ import annotations

import logging
import random
import time
from collections.abc import Callable
from typing import Any
from uuid import UUID

from agent.scheduler import IntervalScheduler, MAX_IDLE_WAIT_SECONDS as MAX_IDLE_WAIT_SECONDS
from agent.snmp_collector import DevicePoller
from agent.snmp_fetch import SnmpFetchCancelled

logger = logging.getLogger("sentinel_agent")

DEFAULT_MAX_CONCURRENT_POLLS = 4
MAX_CONCURRENT_POLLS = 16
# First polls start within STAGGER_SECONDS_PER_DEVICE x devices seconds, at most
# MAX_START_JITTER_SECONDS (and never later than the device's own interval).
STAGGER_SECONDS_PER_DEVICE = 0.25
MAX_START_JITTER_SECONDS = 30.0


class SnmpScheduler(IntervalScheduler[DevicePoller]):
    _prefix = "sentinel-snmp"
    _schedule_warning = "SNMP poll scheduling error: %s"
    _shutdown_warning = "%d SNMP poll(s) still running at shutdown"

    def __init__(
        self,
        pollers: list[DevicePoller],
        *,
        sink: Callable[[dict[str, Any]], None],
        max_workers: int = DEFAULT_MAX_CONCURRENT_POLLS,
        time_fn: Callable[[], float] = time.monotonic,
        rng: random.Random | None = None,
    ) -> None:
        super().__init__(
            [poller for poller in pollers if poller.device.enabled],
            sink,
            max(1, min(max_workers, MAX_CONCURRENT_POLLS)),
            time_fn,
        )
        self._rng = rng or random.Random()

    @property
    def has_devices(self) -> bool:
        return bool(self._jobs)

    @property
    def device_count(self) -> int:
        """Number of enabled devices this scheduler polls."""
        return len(self._jobs)

    def _job_id(self, poller: DevicePoller) -> UUID:
        return poller.device.id

    def _interval(self, poller: DevicePoller) -> float:
        return poller.device.poll_interval_seconds

    def _initial_due(self, now: float) -> dict[UUID, float]:
        window = min(
            MAX_START_JITTER_SECONDS, STAGGER_SECONDS_PER_DEVICE * len(self._jobs)
        )
        return {
            poller.device.id: now
            + self._rng.uniform(0.0, min(float(poller.device.poll_interval_seconds), window))
            for poller in self._jobs
        }

    def _run_one(self, poller: DevicePoller) -> None:
        if self._stop.is_set():
            return
        try:
            poll = poller.poll(cancel=self._stop)
        except SnmpFetchCancelled:
            return
        except Exception as exc:  # noqa: BLE001 - one device must not affect others
            logger.warning("SNMP poll failed for device %s: %s", poller.device.id, exc)
            return
        try:
            self._sink(poll)
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "SNMP poll for device %s could not be stored: %s", poller.device.id, exc
            )
