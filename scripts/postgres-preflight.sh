#!/usr/bin/env bash
# Read-only check before starting a PostgreSQL 19 Compose installation.
# Earlier database volumes must stay in their original project. Restore a dump
# into a new project instead of starting an empty database alongside them.
# Exit codes: 0 ready, 1 legacy data, 3 configuration or inspection error.
set -euo pipefail

usage() {
    sed -n '2,/^set -euo/p' "$0" | sed -e '/^set -euo/d' -e 's/^# \{0,1\}//'
}

say() { echo "preflight: $*"; }
error() { say "ERROR: $1"; exit 3; }

case "${1:-}" in
    -h|--help) usage; exit 0 ;;
esac
[ "$#" -eq 0 ] || { usage >&2; exit 3; }

config=$(docker compose config) || error "docker compose cannot resolve the configuration"
selected_key=$(docker compose config --volumes) || error "docker compose cannot list the volumes"
project=$(awk '/^name:/ { print $2; exit }' <<<"$config")
[ -n "$project" ] || error "cannot determine the Compose project name"
[ "$selected_key" = postgres19_data ] || error "unsupported database volume '$selected_key'"
volumes=$(docker volume ls --quiet) || error "cannot list Docker volumes"
has_volume() { grep -Fxq -- "$1" <<<"$volumes"; }

say "project '$project' selects PostgreSQL 19"
for key in postgres_data postgres18_data; do
    if has_volume "${project}_$key"; then
        say "REFUSED: older volume ${project}_$key exists. Restore into a fresh project as described in docs/server-deployment.md."
        exit 1
    fi
done
if has_volume "${project}_postgres19_data"; then
    say "OK: existing PostgreSQL 19 installation."
else
    say "OK: new installation. With POSTGRES_PASSWORD in .env the first start requires SENTINEL_POSTGRES_INITIALIZE=true."
fi
