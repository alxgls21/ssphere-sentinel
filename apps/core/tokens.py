"""Random tokens for agent enrollment and DNS ownership checks."""

import secrets

TOKEN_BYTES = 32


def generate_token() -> str:
    return secrets.token_urlsafe(TOKEN_BYTES)
