"""Agent token generation and hashing.

Raw tokens are high-entropy secrets. Only HMAC-SHA256 digests (peppered with
``AGENT_TOKEN_PEPPER``) are persisted. Never log or store the raw token.
"""

from __future__ import annotations

import hashlib
import hmac

from django.conf import settings

from apps.core.tokens import TOKEN_BYTES as TOKEN_BYTES, generate_token as generate_token


def hash_token(raw_token: str) -> str:
    """Return a deterministic HMAC-SHA256 digest for storage and lookup."""
    return hmac.new(
        key=settings.AGENT_TOKEN_PEPPER.encode("utf-8"),
        msg=raw_token.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).hexdigest()
