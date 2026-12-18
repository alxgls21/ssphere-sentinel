"""Fixed-size worker pool with a single in-flight job per monitored object."""

from __future__ import annotations

import logging
import threading
from abc import ABC, abstractmethod
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor, wait
from functools import partial
from typing import Any, Generic, TypeVar
from uuid import UUID

logger = logging.getLogger("sentinel_agent")
MAX_IDLE_WAIT_SECONDS = 5.0
Job = TypeVar("Job")


class IntervalScheduler(ABC, Generic[Job]):
    _prefix: str
    _schedule_warning: str
    _shutdown_warning: str

    def __init__(
        self,
        jobs: list[Job],
        sink: Callable[[dict[str, Any]], None],
        max_workers: int,
        time_fn: Callable[[], float],
    ) -> None:
        self._jobs = jobs
        self._sink = sink
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._max_workers = max_workers
        self._time_fn = time_fn
        self._lock = threading.Lock()
        self._in_flight: dict[UUID, Future[None]] = {}
        self._next_due: dict[UUID, float] = {}
        self._executor: ThreadPoolExecutor | None = None
        self._thread: threading.Thread | None = None

    @abstractmethod
    def _job_id(self, job: Job) -> UUID: ...

    @abstractmethod
    def _interval(self, job: Job) -> float: ...

    @abstractmethod
    def _run_one(self, job: Job) -> None: ...

    def _initial_due(self, now: float) -> dict[UUID, float]:
        return {self._job_id(job): now for job in self._jobs}

    @property
    def max_workers(self) -> int:
        return self._max_workers

    def start(self) -> None:
        if not self._jobs or self._thread is not None:
            return
        self._executor = ThreadPoolExecutor(
            max_workers=self._max_workers, thread_name_prefix=self._prefix
        )
        now = self._time_fn()
        self._next_due = self._initial_due(now)
        self._thread = threading.Thread(
            target=self._loop, name=f"{self._prefix}-scheduler", daemon=True
        )
        self._thread.start()

    def stop(self, timeout: float = 10.0) -> bool:
        """Stop dispatching and wait for running jobs up to the timeout."""
        self._stop.set()
        self._wake.set()
        if self._thread is not None:
            self._thread.join(timeout)
        if self._executor is None:
            return True
        self._executor.shutdown(wait=False, cancel_futures=True)
        with self._lock:
            pending = list(self._in_flight.values())
        # Futures cancelled by shutdown never reach a "done" state for wait().
        running = [future for future in pending if not future.cancelled()]
        _done, not_done = wait(running, timeout=timeout)
        if not_done:
            logger.warning(self._shutdown_warning, len(not_done))
        return not not_done

    def run_once(self, timeout: float | None = None) -> int:
        """Run every enabled job once for the CLI and return the number submitted."""
        if not self._jobs:
            return 0
        with ThreadPoolExecutor(
            max_workers=self._max_workers, thread_name_prefix=self._prefix
        ) as executor:
            futures = [executor.submit(self._run_one, job) for job in self._jobs]
            wait(futures, timeout=timeout)
            if timeout is not None:
                self._stop.set()
        return len(futures)

    # -- internals -----------------------------------------------------------------

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                delay = self._dispatch_due()
            except Exception as exc:  # noqa: BLE001 - scheduler must keep running
                logger.warning(self._schedule_warning, exc)
                delay = MAX_IDLE_WAIT_SECONDS
            self._wake.wait(timeout=delay)
            self._wake.clear()

    def _dispatch_due(self) -> float:
        now = self._time_fn()
        soonest: float | None = None
        for job in self._jobs:
            job_id = self._job_id(job)
            with self._lock:
                busy = job_id in self._in_flight
            due = self._next_due[job_id]
            if busy:
                continue  # completion wakes the loop
            if now >= due:
                if not self._submit(job, job_id):
                    return MAX_IDLE_WAIT_SECONDS
                interval = self._interval(job)
                following = due + interval
                # After a stall, skip missed slots instead of bursting.
                self._next_due[job_id] = following if following > now else now + interval
                continue
            soonest = due if soonest is None else min(soonest, due)
        if soonest is None:
            return MAX_IDLE_WAIT_SECONDS
        return max(0.0, min(soonest - now, MAX_IDLE_WAIT_SECONDS))

    def _submit(self, job: Job, job_id: UUID) -> bool:
        if self._executor is None or self._stop.is_set():
            return False
        with self._lock:
            try:
                future = self._executor.submit(self._run_one, job)
            except RuntimeError:  # executor already shut down
                return False
            self._in_flight[job_id] = future
        future.add_done_callback(partial(self._finished, job_id))
        return True

    def _finished(self, job_id: UUID, _future: Future[None]) -> None:
        with self._lock:
            self._in_flight.pop(job_id, None)
        self._wake.set()
