# First server pilot

Use a fresh Linux host or an isolated project with Docker Engine 24+, Compose
2.24.6 or newer and a free local port 8000. Published images target linux/amd64.
Keep existing monitoring active. This procedure creates a new PostgreSQL 19
database. For existing data, read [Moving to PostgreSQL 19](server-deployment.md#moving-to-postgresql-19)
before touching the old deployment.

## Install from a published candidate

Wait for the **Release** workflow to succeed. Pick the exact candidate from
[Releases](https://github.com/alxgls21/ssphere-sentinel/releases), including
the suffix. Run the following in a fresh directory. Stop if a command fails.

```bash
set -e
version=0.9.6-rc.1
base=https://github.com/alxgls21/ssphere-sentinel/releases/download/v$version
curl -fsSLO "$base/install.sh"
curl -fsSLO "$base/SHA256SUMS"
sha256sum --check --ignore-missing SHA256SUMS
sudo bash install.sh --version "$version" --dir /opt/ssphere-sentinel-pilot
```

Choose the HTTPS reverse proxy option if you already have a TLS proxy on
this host. Otherwise use the documented [Cloudflare Tunnel setup](server-deployment.md#option-a-cloudflare-tunnel).
Restrict the console to trusted operators. Keep the setup code private.
Confirm that the image registry is accessible from the target server.
A permissions error pulling an image calls for checking package visibility
or authenticating Docker to GHCR with read access.

## Alternative for a private source build

Use this route if the release is unpublished. In a **fresh** extracted source
tree, with Docker permissions, run the commands below. The example uses a
loopback-only listener for testing from a laptop. Use a unique project name
and stop if the preflight reports any existing volume.

```bash
set -e
umask 077
test ! -e .env
test ! -e secrets
printf '%s\n' COMPOSE_PROJECT_NAME=sentinel-pilot-096rc1 \
    SENTINEL_URL=http://127.0.0.1:8000 SENTINEL_POSTGRES=19 \
    SENTINEL_HTTP_BIND=127.0.0.1 SENTINEL_HTTP_PORT=8000 > .env
docker compose config --quiet
scripts/postgres-preflight.sh | grep -F 'OK: new installation'
docker compose up -d --build --wait --wait-timeout 600
docker compose logs web | grep 'setup:'
```

On your laptop open an SSH tunnel, replacing the login and host.

```bash
ssh -N -L 127.0.0.1:8000:127.0.0.1:8000 user@server
```

Open http://127.0.0.1:8000 and create the first administrator. Keep the tunnel
open while using the console. For remote agents or real users, configure
[HTTPS](server-deployment.md#3-https), change SENTINEL_URL to the reachable
HTTPS origin and run `docker compose up -d --wait` before enrollment.
A loopback URL points each remote agent back at its own machine.

## Verify the installation

Run from the installation directory. Use the same Compose project and Docker
permissions as the installation. For a tunnel, check readiness through its
HTTPS address instead of curl on the host.

```bash
docker compose ps -a
curl -fsS http://127.0.0.1:8000/health/ready/
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SHOW server_version"'
docker compose exec -T web python manage.py migrate --check
```

Expect healthy long-running services, successful one-shot init and migrate
jobs, a successful readiness response and a 19.x server. Verify that sign-in
works after signing out. Back up the database, .env, secrets and any tunnel
configuration using the [backup procedure](server-deployment.md#backups).
Test a restore in a different project before depending on those backups.

## Seven-day acceptance check

1. Enroll one disposable [agent](agent-deployment.md) using the matching
   release tag. Confirm fresh measurements and time stamps before adding hosts.
2. Configure SMTP and enable notifications for a test recipient. Stop the
   test agent long enough to trigger an incident, restart it, then confirm
   both the incident and its recovery in the console and by email.
3. Restart the pilot host during a maintenance window. Check readiness, sign-in,
   historical data and agent reconnection. Verify that a new setup code is
   no longer issued.
4. Record CPU, memory, disk space, database growth, delayed samples and
   unexpected alerts daily. Review the email queue and worker status under
   Settings. Compare against your existing monitoring.
5. If checks fail, keep the previous monitoring in place. Stop the pilot with
   `docker compose stop` and preserve its volumes and secrets for diagnosis.
   Never use `down --volumes` on an installation you intend to keep.
