#!/usr/bin/env bash
# Create throwaway .env and .env.tunnel files for CI from the shipped example.
# Every secret is random per run, masked in the log of a GitHub Actions job;
# nothing is stored in the repository.
#
set -euo pipefail

if [ "$#" -gt 1 ] || [ "${1-19}" != 19 ]; then
    echo "usage: ci-env.sh [19]" >&2
    exit 2
fi

secret() { python3 -c 'import secrets; print(secrets.token_urlsafe(48))'; }
mask() { if [ "${GITHUB_ACTIONS:-}" = true ]; then echo "::add-mask::$1"; fi; }

django_key=$(secret)
pepper=$(secret)
bootstrap=$(secret)
mask "$django_key"
mask "$pepper"
mask "$bootstrap"

sed -E \
    -e "s|^(# )?DJANGO_SECRET_KEY=.*|DJANGO_SECRET_KEY=$django_key|" \
    -e "s|^(# )?AGENT_TOKEN_PEPPER=.*|AGENT_TOKEN_PEPPER=$pepper|" \
    -e "s|^(# )?POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$bootstrap|" \
    -e 's|^# SENTINEL_POSTGRES_INITIALIZE=true|SENTINEL_POSTGRES_INITIALIZE=true|' \
    -e 's|^DJANGO_ALLOWED_HOSTS=.*|DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1,sentinel.example.test|' \
    .env.example > .env
grep -qx 'SENTINEL_POSTGRES_INITIALIZE=true' .env || { echo "initialization is not authorized in .env" >&2; exit 1; }
grep -qx 'SENTINEL_POSTGRES=19' .env || { echo "PostgreSQL 19 is not selected in .env" >&2; exit 1; }
# Nothing the CI starts is reachable from outside the host it runs on.
printf 'SENTINEL_HTTP_BIND=127.0.0.1\n' >> .env
# A public name served over HTTPS in front of the proxy, as the deployment guide
# sets one up (check-server.sh signs in with it).
grep -qx 'DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1,sentinel.example.test' .env \
    || { echo "DJANGO_ALLOWED_HOSTS is not set in .env" >&2; exit 1; }
printf 'DJANGO_CSRF_TRUSTED_ORIGINS=https://sentinel.example.test\n' >> .env
if grep -q '=change-me' .env; then
    echo "placeholder secret left in .env" >&2
    exit 1
fi
# Only used to validate compose.tunnel.yml; no tunnel is started in CI.
echo "TUNNEL_TOKEN=ci-placeholder-not-a-real-token" > .env.tunnel
