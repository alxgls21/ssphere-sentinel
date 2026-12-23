"""The offline threshold: how long a server may be silent (``last_seen_at``) and still be live."""

from django.conf import settings


def offline_threshold_seconds() -> int:
    return int(settings.SENTINEL_OFFLINE_THRESHOLD)
