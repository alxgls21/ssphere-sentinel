#!/usr/bin/env bash
# CI only. Rehearse restore and rollback on two isolated PostgreSQL 19 projects.
set -euo pipefail

fail() { echo "FAIL: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

[ "${GITHUB_ACTIONS:-}" = true ] || fail "CI only"
[ -z "${COMPOSE_PROJECT_NAME:-}" ] || fail "use a fresh checkout with no project override"
restore_project=
preflight=scripts/postgres-preflight.sh
work=$(mktemp -d)
cleanup() {
    if [ -n "${restore_project:-}" ]; then
        COMPOSE_PROJECT_NAME="$restore_project" docker compose down --volumes || true
    fi
    rm -rf "$work"
}
trap cleanup EXIT

# New installations select PostgreSQL 19 with a line of .env.example and
# authorize the first start of its empty database.
grep -qx 'SENTINEL_POSTGRES=19' .env || fail ".env does not select PostgreSQL 19"
grep -qx 'SENTINEL_POSTGRES_INITIALIZE=true' .env || fail ".env does not authorize the first start"

edit_env() { grep -v "$1" .env > "$work/.env" && cp "$work/.env" .env; }
authorize_initialization() { revoke_initialization && echo 'SENTINEL_POSTGRES_INITIALIZE=true' >> .env; }
revoke_initialization() { edit_env '^SENTINEL_POSTGRES_INITIALIZE='; }

run_preflight() {
    local output
    output=$("$preflight") || fail "database preflight refused the installation"
    echo "$output"
    grep -Fq -- "$1" <<<"$output" || fail "preflight did not report $1"
}

sql() { docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1'; }
server_version() { echo 'SHOW server_version_num;' | sql; }
data_directory() { echo 'SHOW data_directory;' | sql; }

# Exact row count of every table, to compare before and after. Not those of the
# alert engine, which writes on its own while it runs (its evaluation of the
# seeded objects), nor the setup code, which web replaces at every start while
# there is no user and removes once there is (apps/console/setup.py): the dump
# and restore carry them like any other table.
table_counts() {
    sql <<'SQL'
SELECT table_name || ' ' || (xpath('/row/c/text()',
    query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT LIKE 'alerts\_%'
    AND table_name <> 'console_setupcode'
ORDER BY 1;
SQL
}

# rehearsal <seed|fingerprint>: run .github/scripts/rehearsal_data.py in the web
# container. The code is passed with -c (the shell's stdin path only runs what
# is already readable) and the shell is told not to import models or announce
# it: that notice goes to stdout, in front of what the script prints.
rehearsal() {
    docker compose exec -T --env "REHEARSAL_ACTION=$1" web \
        python manage.py shell --no-imports -v 0 -c "$(cat .github/scripts/rehearsal_data.py)"
}

# The seeded records, as the database holds them now, must be those seeded before the backup.
assert_rehearsal_data() {  # assert_rehearsal_data <where>
    rehearsal fingerprint > "$work/data-now" || fail "the test data cannot be read $1"
    diff -u "$work/data-before" "$work/data-now" || fail "the test data differs $1"
}

step "A new installation: the preflight accepts it and the database refuses to initialize unauthorized"
run_preflight "new installation"
revoke_initialization
docker compose up --detach db
docker wait "$(docker compose ps --all --quiet db)" > "$work/exit-code"
[ "$(cat "$work/exit-code")" != 0 ] || fail "the database started without authorization"
logs=$(docker compose logs db 2>&1)
grep -q 'creating one is not authorized' <<<"$logs" || { echo "$logs"; fail "the guard did not explain the refusal"; }
# Compose creates the volume before the container refuses: it is empty, and
# nothing else of the project exists yet, so it can go.
docker compose down --volumes
[ -z "$(docker volume ls --quiet --filter label=com.docker.compose.project)" ] \
    || fail "volumes of the project remain after the cleanup"
authorize_initialization

docker compose up --detach --build --wait --wait-timeout 180
[ "$(server_version)" -ge 190000 ] && [ "$(server_version)" -lt 200000 ] || fail "not running PostgreSQL 19"
[ "$(data_directory)" = "/var/lib/postgresql/19/docker" ] || fail "unexpected data directory $(data_directory)"
rehearsal seed
rehearsal fingerprint > "$work/data-before"
grep -q '^rehearsal total rows=' "$work/data-before" || fail "the test data was not created"
table_counts > "$work/counts-before"
[ "$(grep -c . "$work/counts-before")" -gt 10 ] || fail "row counts were not collected"
# The same records, counted by the database itself rather than through the application.
for expected in 'agents_agent 1' 'auth_user 1' 'infrastructure_dockercontainer 2' \
    'infrastructure_dockerhoststate 1' 'infrastructure_server 1' 'infrastructure_servertelemetry 1' \
    'infrastructure_servertelemetrysample 3' 'inventory_customer 1' 'inventory_site 1' \
    'network_networkmeasurement 4' 'network_networktarget 2'; do
    grep -qx "$expected" "$work/counts-before" || fail "the database does not hold the seeded rows: $expected"
done

step "Back up (documented procedure)"
run_preflight "existing PostgreSQL 19 installation"
docker compose up --detach --wait --wait-timeout 180
table_counts | diff - "$work/counts-before" || fail "counts changed before backup"
docker compose stop web alert-engine notifier domain-verifier maintenance
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
    > "$work/sentinel.dump"
docker compose exec -T db sh -c 'pg_restore --list' < "$work/sentinel.dump" > /dev/null \
    || fail "the dump cannot be read back"
docker compose down

step "Restore into a new PostgreSQL 19 project"
export COMPOSE_PROJECT_NAME=sentinel-restore-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT
run_preflight "new installation"
restore_project=$COMPOSE_PROJECT_NAME
docker compose up --detach --wait --wait-timeout 180 db
[ "$(server_version)" -ge 190000 ] && [ "$(server_version)" -lt 200000 ] || fail "not running PostgreSQL 19"
[ "$(data_directory)" = "/var/lib/postgresql/19/docker" ] || fail "unexpected data directory $(data_directory)"
docker compose exec -T db sh -c \
    'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --single-transaction --exit-on-error' \
    < "$work/sentinel.dump"
docker compose exec -T db sh -c 'vacuumdb -U "$POSTGRES_USER" -d "$POSTGRES_DB" --analyze-only'
table_counts | diff -u "$work/counts-before" - || fail "row counts differ after the restore"

step "The application runs on the restored PostgreSQL 19 database, without authorization"
# The cluster exists, so the authorization is no longer needed (nor wanted).
revoke_initialization
run_preflight "existing PostgreSQL 19 installation"
docker compose up --detach --wait --wait-timeout 180
docker compose exec -T web python manage.py migrate --check
assert_rehearsal_data "after the restore"
.github/scripts/check-server.sh
docker compose stop web alert-engine notifier domain-verifier maintenance
table_counts | diff -u "$work/counts-before" - || fail "row counts changed while the application ran"

step "Roll back to the untouched source volume"
docker compose down --volumes
restore_project=
unset COMPOSE_PROJECT_NAME
run_preflight "existing PostgreSQL 19 installation"
docker compose up --detach --wait --wait-timeout 180
table_counts | diff -u "$work/counts-before" - || fail "row counts differ after rollback"
assert_rehearsal_data "after the rollback"
