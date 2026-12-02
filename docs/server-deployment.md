# Server deployment (Docker Compose)

The server runs as three main containers: `proxy` (nginx, non-root,
read-only filesystem: the web console and, on the same address, everything
`web` serves), `web` (Django on Gunicorn, non-root, read-only filesystem, not
published on the host) and `db` (PostgreSQL, not published on the host: 18 for
new installations, see [PostgreSQL versions](#postgresql-versions)).
TLS is terminated in front of `proxy`: by Cloudflare Tunnel (no inbound ports)
or by a reverse proxy on the host. Replace `<tag>` with the release you deploy.

`proxy` is the only service with a published port (`SENTINEL_HTTP_BIND`,
`SENTINEL_HTTP_PORT`, default port 8000). What it serves:

| Path | Served by |
| --- | --- |
| `/api/` (console and agent APIs), `/health/` | `web`, through the proxy |
| `/assets/` | the console's files, built into the `proxy` image (cached for good: their names change with their content) |
| everything else | the console's `index.html` (its own routes, such as `/servers`) |

`proxy` shares a network (`edge`) with `web` only; PostgreSQL and the workers
are on the internal network, which `proxy` cannot reach. It holds no setting
and no secret. Its image is built from `frontend/` with
[deploy/frontend/Dockerfile](../deploy/frontend/Dockerfile) by the same
`docker compose up -d --build`; nothing is configured on the host. While `web`
restarts, the console still loads and the APIs answer `503
{"error": {"code": "unavailable", ...}}`.

Requirements: Docker Engine 24+ with Docker Compose 2.24 or later
(`docker compose`), about 1 GB of RAM, and a DNS name for the server.

## 1. Configure

Install with one command (recommended), from a release by hand, or from a
checkout of the repository (the images are built on the server).

### Install with one command

On a Linux server with Docker Engine 24+ and its Compose plugin (2.24+):

```bash
curl -fsSL https://github.com/alxgls21/ssphere-sentinel/releases/latest/download/install.sh | sudo bash
```

It asks for the console's address and how it is reached (Cloudflare Tunnel,
with the tunnel's token, typed hidden; a reverse proxy on this server; or the
local network only, over plain HTTP), downloads the latest release's bundle,
checks its SHA-256, writes `.env` in `/opt/ssphere-sentinel` (no secret: they
are created on the first start, [Settings](#settings)), starts everything and
prints the setup code of the first administrator. It checks the server first:
Linux, Docker Engine and Compose versions, memory, the port. It never installs
Docker itself.

The same command updates an installation it made: it takes a backup first
(`pg_dump` of the database, and `.env`, `.env.tunnel` and `./secrets`, in
`/opt/ssphere-sentinel/backups`; `--no-backup` skips it), keeps the settings
and the secrets, and starts the new release. It never goes back to an older
release (restore the backup instead), and it never touches a checkout of the
repository.

To read it before it runs, download `install.sh` and `SHA256SUMS` from the
[release](https://github.com/alxgls21/ssphere-sentinel/releases), check them
(`sha256sum --check --ignore-missing SHA256SUMS`), then run
`sudo bash install.sh`. `bash install.sh --help` lists the options that answer
its questions on the command line (`--url`, `--tunnel`,
`--tunnel-token-file`, `--proxy`, `--local`, `--port`, `--version`, `--dir`,
`--yes`). The checksum shows that the files are the release's as published;
that the release was built by this repository's workflow, the attestation of
its images shows (below).

Then continue with [HTTPS](#3-https): the Cloudflare public hostname, or the
reverse proxy.

### Install from a release

Each [release](https://github.com/alxgls21/ssphere-sentinel/releases) has an
installation bundle, `sentinel-<version>.tar.gz`, and its checksum. The bundle
holds the Compose files, with the release's images named by their digest, the
settings template and the preflight script; this is what `install.sh` does,
by hand:

```bash
version=0.9.5   # the release you deploy
mkdir -p /opt/ssphere-sentinel && cd /opt/ssphere-sentinel
base=https://github.com/alxgls21/ssphere-sentinel/releases/download/v$version
curl -fsSLO "$base/sentinel-$version.tar.gz"
curl -fsSLO "$base/SHA256SUMS"
sha256sum --check --ignore-missing SHA256SUMS
tar -xzf "sentinel-$version.tar.gz" --strip-components 1
```

The images (`ghcr.io/alxgls21/ssphere-sentinel` and
`ghcr.io/alxgls21/ssphere-sentinel-proxy`) carry a provenance attestation of
the workflow that built them; with the GitHub CLI, check one with
`gh attestation verify oci://<image>@<digest> --repo alxgls21/ssphere-sentinel`
(the digests are in the release notes and in `compose.yml`). The separate
database logins ([below](#separate-database-logins)) need a checkout:
`scripts/postgres-roles.sh` runs Python code of the repository.

Then create `.env` as below. Every command in this guide works the same; the
`--build` of `docker compose up -d --build` has nothing to build.

### Install from a checkout

```bash
git clone https://github.com/alxgls21/ssphere-sentinel.git /opt/ssphere-sentinel
cd /opt/ssphere-sentinel
git checkout <tag>
```

### Settings

A new installation needs its address and its PostgreSQL version, nothing
secret:

```bash
umask 077
printf '%s\n' \
    'SENTINEL_URL=https://sentinel.example.com' \
    'SENTINEL_POSTGRES=18' \
    'SENTINEL_HTTP_BIND=127.0.0.1' > .env
```

`SENTINEL_URL` is the address the console is opened at. It is the host Django
answers to, the origin sign-ins come from, the address in the emails, and,
being `https://`, makes the session and CSRF cookies Secure. (An `http://`
address, for a trusted local network only, makes them plain, and
`manage.py check --deploy` warns about it.) `SENTINEL_HTTP_BIND=127.0.0.1`
keeps the plain-HTTP port of the proxy for the TLS front end on this host;
with an `https://` address, `manage.py check --deploy` warns
(`sentinel.W005`) when `.env` leaves it out or sets an address that is not
loopback.

The secrets are created on the first start: the one-shot `init` service
writes the Django secret key, the agents' token pepper and the database
password to `./secrets`, each a file that only the application's user
(UID 10001) can read, mounted read-only into the application's containers and
the database. It also authorizes the new database, so this installation needs
no `SENTINEL_POSTGRES_INITIALIZE`. Back the directory up with `.env`
([Backups](#backups)): without it the database does not open and every agent
token is invalid.

Every setting of [.env.example](../.env.example) may be added to `.env`;
`DJANGO_ALLOWED_HOSTS` and `DJANGO_CSRF_TRUSTED_ORIGINS` add to what
`SENTINEL_URL` gives.

#### Secrets in .env

Installations made before, and anyone who prefers it, keep the secrets in
`.env`; whatever `.env` sets is used, and `./secrets` stays empty:

```bash
cp .env.example .env
chmod 600 .env
```

Generate three different secrets and set them in `.env` (the lines are there,
commented out) as `DJANGO_SECRET_KEY`, `AGENT_TOKEN_PEPPER` and
`POSTGRES_PASSWORD`:

```bash
python3 -c 'import secrets; print(secrets.token_urlsafe(50))'
```

Then set at least:

```dotenv
# The address the console is opened at: the links in the incident emails come from it.
SENTINEL_URL=https://sentinel.example.com
DJANGO_DEBUG=false
DJANGO_ALLOWED_HOSTS=sentinel.example.com
DJANGO_CSRF_TRUSTED_ORIGINS=https://sentinel.example.com
# Only the TLS front end (on this host) should reach the plain-HTTP port of the proxy.
SENTINEL_HTTP_BIND=127.0.0.1
# First start of a new installation only; remove it afterwards.
SENTINEL_POSTGRES_INITIALIZE=true
```

PostgreSQL 18 creates its empty database only when `SENTINEL_POSTGRES_INITIALIZE=true`
authorizes it (see [PostgreSQL versions](#postgresql-versions)).

The server refuses to start with the example `DJANGO_SECRET_KEY` while
`DJANGO_DEBUG=false`. Choose the `AGENT_TOKEN_PEPPER` before creating agents:
changing it later invalidates every agent token.

## 2. Start

```bash
scripts/postgres-preflight.sh         # read-only check of the database volumes
docker compose up -d --build
docker compose ps                     # db, web, proxy and the workers "healthy"
curl -fsS http://127.0.0.1:8000/health/ready/
docker compose logs web | grep 'setup:'   # the setup code
```

The first administrator is created in the console: while the installation has
no user, the console asks for the setup code that `web` prints in its log (a
new one at every start of `web`, until the administrator exists), then for the
administrator's user name, email and password. Only someone who can read the
server's logs can do this, even when the console is already on the internet.
(Or create the administrator on the server:
`docker compose exec web python manage.py createsuperuser`, which ends the
setup as well.)

Once HTTPS is set up (step 3), the console is at `https://sentinel.example.com/`.
Other console users are created there, in **Settings → Users & access**.

With the secrets in `.env`: once the first start has succeeded, delete the
`SENTINEL_POSTGRES_INITIALIZE` line from `.env` and run `docker compose up -d` (the `db` container is
recreated once, its data is not touched). From then on a missing database
volume stops the database instead of silently creating an empty one.

On every start the `web` container waits for PostgreSQL and applies database
migrations before Gunicorn starts. The workers start with it and wait until
the migrations are applied: `alert-engine` (see
[Alerts and email notifications](#alerts-and-email-notifications)), `notifier`
(idle until email is set up), `domain-verifier` (see
[Website domains](#website-domains)) and `maintenance` (see
[Retention](#retention)).
These services restart automatically (`restart: unless-stopped`), also after a
reboot of the Docker host.

Before `web`, every `docker compose up` runs the one-shot `migrate` service,
which exits with status 0: in the default configuration it has nothing to do,
because `web` applies the migrations itself (`docker compose ps --all` lists it
as exited).

Health endpoints, also used by the image's `HEALTHCHECK`:

| Endpoint | Meaning |
| --- | --- |
| `GET /health/` | Liveness: Gunicorn and Django answer (`{"status": "ok"}`) |
| `GET /health/ready/` | Readiness: the database is reachable (`200`, or `503 {"status": "unavailable"}`) |

They answer requests by IP address and over plain HTTP (no `ALLOWED_HOSTS`
check, no HTTPS redirect) and expose no configuration or error details.

## 3. HTTPS

Choose one front end. In both, HTTPS is enforced in front of the `proxy`
service; Django uses Secure cookies and `DJANGO_CSRF_TRUSTED_ORIGINS` (the
console signs in with it) and does not need to trust any
forwarded header. See [security.md](security.md) for the trusted proxy boundary
if you want Django itself to redirect to HTTPS or send HSTS.

### Option A: Cloudflare Tunnel

No inbound port is opened on the host; `cloudflared` connects out to
Cloudflare and forwards requests to `proxy` over the `edge` network (it cannot
reach PostgreSQL or the workers).

1. In Cloudflare Zero Trust, create a tunnel (**Networks → Tunnels → Create a
   tunnel → Cloudflared**) and give it a name. The next page shows commands to
   install a connector: copy only the token (the long value after `--token`)
   and install nothing. The connector is the `cloudflared` service of the
   Compose stack. The page's button to continue stays disabled until a
   connector connects, which happens in step 3: leave the page there.
2. Store the token in its own file, so the `web` container never sees it:

   ```bash
   install -m 0600 /dev/null .env.tunnel
   echo 'TUNNEL_TOKEN=<tunnel-token>' > .env.tunnel
   ```

3. Start everything with the tunnel overlay:

   ```bash
   docker compose -f compose.yml -f compose.tunnel.yml up -d --build
   ```

4. Once the tunnel's status is **Healthy**, open it from the list of tunnels
   (**Networks → Tunnels**, the tunnel, **Edit**) and add a **public hostname**
   (in newer versions of the dashboard, a published application route):
   `sentinel.example.com`, service type `HTTP`, URL `proxy:8080`. A tunnel set
   up for an earlier release points to `web:8000`, which does not serve the
   console: change it to `proxy:8080`.
5. In the Cloudflare dashboard for the zone, enable **SSL/TLS → Edge
   Certificates → Always Use HTTPS** and HSTS there.

Keep `DJANGO_SECURE_SSL_REDIRECT=false`: requests reach Gunicorn over plain
HTTP from the proxy, an untrusted address, so Django sees `http` and a
Django-side redirect would loop. Cloudflare already redirects clients to HTTPS.

Agents are HTTP clients, not browsers. Make sure nothing on Cloudflare
challenges them: exempt `/api/v1/agent/` from Bot Fight Mode, managed
challenges and rate-limiting rules that could block a host sending a request
every 30 seconds, and do not put that path behind Cloudflare Access.

### Option B: reverse proxy on the host

Any TLS reverse proxy works. With [Caddy](https://caddyserver.com/), which
obtains certificates automatically:

```caddyfile
sentinel.example.com {
    reverse_proxy 127.0.0.1:8000
    header Strict-Transport-Security "max-age=31536000"
}
```

Caddy redirects HTTP to HTTPS and sends HSTS itself, so Django's redirect and
HSTS settings can stay off. Open ports 80 and 443 in the host firewall; port
8000 (the `proxy` service) stays bound to `127.0.0.1` (`SENTINEL_HTTP_BIND`).
Pass the `Host` header on unchanged (Caddy and most proxies do): Django checks
it against `DJANGO_ALLOWED_HOSTS` and the `Origin` of every sign-in against it.

### Request body size

A heartbeat is one JSON request. It takes a few kilobytes without SNMP, and an
agent that polls SNMP devices or watches many containers sends more, up to
**2,500,000 bytes**: the agent counts each request in the bytes it sends and
never goes above that. Everything between the agent and Sentinel must accept
bodies of at least that size; 3 MB leaves room.

- **Sentinel.** Django refuses a body over `DATA_UPLOAD_MAX_MEMORY_SIZE`, 2,621,440
  bytes (2.5 MiB), its default, with HTTP 400. Sentinel does not change it.
  Gunicorn does not limit the body.
- **The `proxy` service** accepts 3 MB (`client_max_body_size 3m`).
- **The front end** in front of it may refuse less, and it does so before
  Sentinel sees the request: nothing is recorded, not even that the agent is
  alive.

| Front end | Default | What to set |
| --- | --- | --- |
| nginx | `client_max_body_size 1m`: a larger body gets `413 Request Entity Too Large` | `client_max_body_size 3m;` in the `server` or `location` that proxies Sentinel |
| Apache httpd | `LimitRequestBody`: 1 GiB in Apache 2.4 (0, no limit, in versions up to 2.4.53) | if you set one, at least `3145728` |
| Caddy | no limit | if you set one with `request_body { max_size ... }`, at least `3MB` |
| Traefik | no limit | if you use the `buffering` middleware, `maxRequestBodyBytes` of at least `3000000` |
| Cloudflare (Tunnel or proxy) | 100 MB on the Free and Pro plans, far above | a WAF or custom rule that limits the body size must allow 3 MB |

Other proxies, API gateways, load balancers and WAFs have limits of their own;
check them. To test the path, send a body of 2.4 MB without a token. A front end
that accepts it lets the request through to Sentinel, which answers `401`; one
that refuses it answers `413` (or `400`):

```bash
python3 -c 'print("{\"pad\": \"" + "x" * 2_400_000 + "\"}")' | curl -sS -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' --data-binary @- https://sentinel.example.com/api/v1/agent/heartbeat/
```

An agent whose heartbeat is refused as too large logs `HTTP 413 (request body N
bytes)` or `HTTP 400 (request body N bytes)`, and keeps its queued data
([snmp.md](snmp.md#request-size)).

### Plain HTTP (testing only)

Without a front end, set `SENTINEL_HTTP_BIND=0.0.0.0` and, to sign in to the
console over `http://` from another machine,
`DJANGO_SESSION_COOKIE_SECURE=false` and `DJANGO_CSRF_COOKIE_SECURE=false`. Agent tokens and passwords then cross
the network unencrypted; the agent logs a warning for `http://` URLs.

## 4. Add monitored hosts

In the console, **Servers → Add server** (also offered on the Overview while
nothing is monitored, and in the command palette): give the host a name, place
it on a site (which decides who sees it; without one, only accounts that see
every customer do), and the console creates the server and its agent. The
agent's token is shown **once**, with the server's address and the commands
that install the agent on a Linux host ([agent-deployment.md](agent-deployment.md));
the commands read the token hidden from the terminal into the root-only
environment file, so it is never on a command line. The server's page then
shows its agent, where a token is rotated (the old one stops working at once)
and the agent is disabled or enabled. This is offered to the accounts that may
change alert rules and hold the model permissions for the same actions
(`alerts.change_alertrule` with access to every customer, plus
`infrastructure.add_server`, `agents.add_agent` and `agents.change_agent`: an
administrator, or an account whose role includes them). The address in the answer and
in the commands is `SENTINEL_URL`; while it is not set, the console shows the
token without the commands and says to set it, rather than guessing an address
from the request (which is `http://` behind a proxy that ends TLS). The server
stores only a hash of each token, never logs one, and answers it in that one
response only.

The command line remains possible: `python manage.py create_agent`; both make
the token the same way.

The rest of the administration is in the console as well, under **Settings**,
each section offered only to an account that may use it and checked again by
the server on every request ([security.md](security.md#console-authentication-and-access-control)):

- **Customers & sites**: the customers and their sites, which decide who sees
  what. A customer or a site is never deleted while anything still belongs to
  it; the console says what does.
- **Network targets**: the ICMP and TCP targets, with the agent that probes
  each, switched on or off from the list. A target's page (there, and under
  **Network**) shows the entry the agent's own targets file needs for it, to
  copy to the host ([agent-deployment.md](agent-deployment.md#3-configure)):
  the agent reads only its file, so a target saved here is probed once its
  entry is on the host.
- **Devices**: the inventory of devices and how each is polled by SNMP. Only
  the name of a credential profile is kept on the server; the credentials stay
  in the agent's own file ([snmp.md](snmp.md#credentials-are-never-stored)). A
  device with SNMP history is disabled, and deleted after `purge_snmp_data` has
  removed the history.
- **Users & access** (administrators only): accounts, their role (viewer,
  operator, editor, administrator), which customers and sites they see, a new
  password, deactivation, and the unlock of a locked account. The first
  administrator comes from the first-run setup; every other account is created
  here, with a first password the administrator tells the user, who changes it
  in **Settings → Account**.
- **Audit log**: who changed what, and when. Every write above (and adding
  hosts, acknowledging incidents, changing alert rules and domains) is
  recorded; never a password, a token or a credential.
- A server's own page has **Edit** (name, hostname, address, system,
  description, site) and **Delete** (its agent, telemetry and containers go
  with it; measurements, targets and devices stay), after the server's name is
  typed back.

Release 0.9.5 removed the Django admin: everything it did is done in the
console ([upgrade note](#upgrades)).

## Operations

### Logs

```bash
docker compose logs -f web    # Gunicorn and Django (stderr), errors with tracebacks
docker compose logs -f proxy  # nginx: every request, and why web could not be reached
docker compose logs -f alert-engine notifier domain-verifier
docker compose logs -f db
```

Container logs are rotated (5 × 10 MB per service). Django logs at
`DJANGO_LOG_LEVEL` (default `INFO`); 4xx responses such as `Unauthorized:
/api/v1/agent/heartbeat/` appear as warnings, server errors with a traceback.
Request headers, and therefore agent tokens, are never logged. Gunicorn
access logs are off by default; enable them with
`GUNICORN_CMD_ARGS=--access-logfile -` in `.env`.

### Alerts and email notifications

The `alert-engine` service evaluates the alert rules (in the console under
**Settings → Alert rules**) every 30 seconds, and opens and recovers the
incidents the console shows. It runs the application image with the database login of `web` and
never applies migrations: it starts with `web` and waits until the migrations
are applied (by `web`, or by `migrate` with separate database logins). Its
health check fails when a cycle does not begin in time; `docker compose logs
alert-engine` says why a cycle failed.

Email is optional, and off until it is configured: incidents work without it,
and nothing is queued for email meanwhile. To email incidents:

1. Set in `.env` (the password is only ever read from the environment, never
   stored in the database):

   ```dotenv
   SENTINEL_SMTP_HOST=smtp.example.com
   SENTINEL_SMTP_PORT=587
   # starttls (usually 587), tls (implicit TLS, usually 465), or none: only for
   # a relay on a trusted network, and then without credentials.
   SENTINEL_SMTP_SECURITY=starttls
   SENTINEL_SMTP_USER=sentinel@example.com
   # In single quotes, Compose and the shell take a value as written ($, #, <);
   # not one that holds a ' or ends with a \ (choose another password).
   SENTINEL_SMTP_PASSWORD='<password>'
   SENTINEL_EMAIL_FROM='Sentinel <sentinel@example.com>'
   ```

   The links in the emails use `SENTINEL_URL`.

   Only the `notifier` service receives the SMTP password: every other service
   blanks it, and the alert engine only needs to know that email is on.

2. Recreate the notifier with them (it runs in every installation, idle while
   email is off) and send a test email, which reports a failure by its kind
   only (never the server's answer or a credential):

   ```bash
   docker compose up -d
   docker compose exec -T notifier python manage.py send_test_email you@example.com
   ```

3. In the console, each user who should be emailed switches it on in
   **Settings → Notifications**, or an administrator does it for any account in
   **Settings → Users & access** (the account's page, *Notifications* panel):
   critical incidents only (the default) or warnings too, and recoveries (off
   by default). A subscriber needs an active account with an email address and
   console access. Each email covers only the incidents of the sites the user
   may see in the console, and all of this is checked again just before it is
   sent: an email the user may no longer receive is not sent, and
   **Settings → Email log** says why.

What is sent, and when:

* One email when an incident opens and, for subscribers who asked for them, one
  when it recovers; never reminders. What is due to a user at once goes in one
  email.
* A failure the SMTP server may get over (connection, timeout, TLS, rejected
  credentials, a 4xx answer) is tried again after 1, 2, 4 ... minutes, at most
  an hour apart, eight times in all; a 5xx answer to an email fails it at once.
  An email not sent within `SENTINEL_NOTIFICATION_MAX_AGE_HOURS` (default 24) is
  given up, by the notifier or, should it no longer run, by the retention
  commands.
  **Settings → Email log** (administrators) shows each email's status and why
  it failed or was not sent, in plain words; the notifier's log names users by
  id and failures by kind.
* Delivery is at least once. The notifier records each email right after the
  SMTP server accepts it; if it is killed in between, the email is sent again
  about half an hour later (with the same `Message-ID` when it covers the same
  incidents). On `docker compose stop` it finishes the email in progress and
  hands the rest back, within the three minutes Compose gives it; an email that
  takes longer, through a slow server and a large `SENTINEL_SMTP_TIMEOUT`, is
  cut short and sent again later.
* Several notifiers may run (`docker compose up -d --scale notifier=2`): each
  email is taken by one of them.

In the console, each user sets their own email preferences, and users with
the permission *Can send a test email to themselves* can send one to their own
address: the notifier sends it, so it waits until a notifier runs (and expires
after ten minutes). Alert rules can be managed in the console by users with the
alert rule permissions and access to every customer, and the system status by
users with *Can see the system status in the console* and access to every
customer. These permissions come with the roles given in **Settings → Users &
access**.

To stop emailing, remove the `SENTINEL_SMTP_*` settings from `.env`, then
`docker compose up -d`: the notifier goes back to idle.

### Website domains

This release verifies domain ownership by checking a DNS TXT record. Periodic
website uptime, HTTP response time, and TLS expiry checks are outside the
current monitoring scope. In the console, a user with the
domain permissions and access to every customer adds the domain for a customer
(a registrable domain such as `example.co.uk`, or a name under one; never a
public suffix such as `co.uk` or `github.io`, an IP address, or a name of local
use such as `.local`), and gets the record to add:

```text
_ssphere-sentinel.example.com.  TXT  "ssphere-verification=<token>"
```

Each customer gets its own token, also for a domain another customer has; the
token proves who can change the domain's DNS and is not a credential. The record
stays in the DNS. Then the user asks for a verification, which the
`domain-verifier` service answers, not the web process:

1. It asks the resolver of its container (the host's, through Docker; never
   one a user names) only where public suffixes (`com`, `co.uk`) are served.
   From there it follows the delegations itself, without recursion, down to
   the domain's own name servers, and asks every one of them: TXT over UDP,
   and again over TCP when the answer is cut short. A delegation is followed
   only when most of the servers asked give the very same one, so no single
   server, of the domain or above it, can add a name server to those asked; a
   domain delegated to more than 13 name servers is not verified. The name
   servers' addresses are found the same way, never from the resolver: those
   more than half of the servers asked give with the delegation (glue), or
   those the name server's own zone gives, more than half of its servers
   answering and all of them agreeing (at most three lookups deep). A name
   server whose address cannot be found that way is not asked. No cache stands
   between, so a record just added is seen at once. What this protects
   against, and what it does not, is in [the security
   notes](security.md#console-authentication-and-access-control).
2. Only authoritative answers count. The domain is verified when every name
   server that answered has the record and more than half of the domain's name
   servers answered: the names the delegation gives, each counted once however
   many addresses it has (only the parent adds a name). When they disagree the
   change is still spreading (ask again later); when too few answered, or they
   failed, nothing is concluded either way. A CNAME (or a DNAME) is followed,
   at most eight times, but not to a name with no public DNS.
3. It never sends anything to an address that is not public (private, loopback,
   link-local, shared or reserved ranges, IPv4 inside IPv6), nor looks up a name
   server whose name has no public DNS: a domain whose name servers are there is
   not verified. Each verification has a deadline of 30 seconds and a bounded
   number of questions.

It runs in every installation and sends nothing until a verification is asked
for; allow the server to reach the internet on port 53 (UDP and TCP).

A verification no verifier takes within ten minutes expires, and the console
says whether a verifier runs. One domain may be verified every 10 seconds, a
user may ask for 20 verifications in 10 minutes, and at most 200 wait at once.
The permissions (*Can add monitored domain*, *Can view monitored domain*, *Can
ask for a domain's verification*) come with the roles given in **Settings →
Users & access**. Domains are added and verified in **Settings → Domains**; only
an administrator deletes one, and not while a verification waits or runs. Every
domain added, verification asked for and answer is in the configuration trail.
Once verified, a domain retains that status.

### Upgrades

1. Back up the database (see [Backups](#backups)).
2. Review what changed, in particular new settings:

   ```bash
   cd /opt/ssphere-sentinel
   git fetch --tags
   git diff <current-tag> <new-tag> -- .env.example compose.yml deploy/ entrypoint.sh
   ```

3. Deploy:

   ```bash
   git checkout <new-tag>
   scripts/postgres-preflight.sh
   docker compose up -d --build
   docker compose ps
   ```

   Installed with one command: run the same command again
   ([Install with one command](#install-with-one-command)); it takes the backup
   of step 1 itself. Installed from a release by hand: download and check the new release's bundle as in
   [Install from a release](#install-from-a-release), unpack it over the
   installation (`.env` is not in the bundle and stays as it is), compare
   `.env.example` with your `.env` for new settings, then
   `scripts/postgres-preflight.sh`, `docker compose pull` and
   `docker compose up -d`.

Migrations run automatically when the new `web` container starts. Scripts or
units that start the stack with `docker compose start` must use
`docker compose up -d` instead (see [Backups](#backups)).

To roll back, check out the previous tag and restore the backup taken before
the upgrade: migrations are not guaranteed to be reversible. Before checking
out a release without the `migrate` service, the alert engine, the domain
verifier, the `maintenance` service or the `proxy` service, remove their
containers (a service the older `compose.yml` does not know would keep running,
and `proxy` would keep the published port):

```bash
docker compose rm --stop --force migrate alert-engine notifier domain-verifier maintenance proxy
git checkout <previous-tag>
docker compose up -d --build
```

Avoid `--remove-orphans` for this: without the same `-f` files the stack was
started with, it also removes the `cloudflared` container of
`compose.tunnel.yml`.

Updating the repository never changes the database version of an existing
installation: the `db` service follows the `SENTINEL_POSTGRES` setting of your
`.env`, and an `.env` made before PostgreSQL 18 became the default has none,
so `db` stays on PostgreSQL 16 with its current volume. Do not copy that
setting from `.env.example` into an existing installation; follow
[Moving an existing installation to PostgreSQL 18](#moving-an-existing-installation-to-postgresql-18).

**After upgrading to the release that adds the `maintenance` service**: the
retention cleanups run by themselves (remove any cron entries that ran the
`purge_*` commands and `clearsessions`; running them twice does no harm), the
notifier and the domain verifier always run (`COMPOSE_PROFILES` in `.env` is
no longer needed), and the links in the incident emails come from
`SENTINEL_URL`: an `.env` that set `SENTINEL_CONSOLE_URL` sets `SENTINEL_URL`
to the same address instead (`docker compose exec web python manage.py check
--deploy` reports one that was left, sentinel.W004).

**After upgrading to the release that adds the `proxy` service**, the console
is served at the address and port `web` had, and `web` is no longer published
on the host: the agents and the health checks keep their URLs. A
Cloudflare Tunnel must point to `proxy:8080` instead of `web:8000`
([Option A](#option-a-cloudflare-tunnel)); a reverse proxy on the host needs no
change. Anything else that reached `web` on another port or address (a
monitoring probe, say) must use the published port.

**After upgrading to the release that adds the console's server and container
views**, servers and network targets have no site yet, so only users who may
see all customers can see them. Set each one's site in the console, on its
page (a server or network target without a site shows none there); restricted
console users see a server as soon as it has a site they are granted.

**After upgrading to 0.9.5**, the Django admin is gone, and everything it did
is in the console: servers and their agents (**Servers → Add server**, and the
server's page for **Create agent**, **Rotate token** and enabling or disabling
an agent) and, under **Settings**, network targets, devices, customers and
sites, alert rules, domains, users and their access, notifications, the email
log, the audit log and the system status. Bookmarks to `/admin/` now show the
console's "not found". The database keeps the unused table `django_admin_log`,
which does no harm. Access is recovered on the server (this needs shell
access, not a sign-in):

```bash
docker compose exec web python manage.py createsuperuser             # a new administrator
docker compose exec web python manage.py changepassword <user>       # a new password
docker compose exec web python manage.py unlock_login <user>         # or --all
```

### Database migrations

Applied automatically when the `web` container starts (the `migrate` service
has nothing to do in the default configuration); the `alert-engine`,
`notifier`, `domain-verifier` and `maintenance` services never apply them. To inspect or run them by hand:

```bash
docker compose exec web python manage.py showmigrations
docker compose run --rm web python manage.py migrate
```

Always back up first. Native installations run `python manage.py migrate`
with the production environment loaded. With
[separate database logins](#separate-database-logins) `web` cannot change the
schema: the `migrate` service applies them (`docker compose up -d`, or
`docker compose run --rm migrate apply-migrations`).

### Separate database logins

By default one PostgreSQL login does everything: the superuser the database
image creates, whose password `web` holds. With `SENTINEL_DB_ROLES=separate`
no Sentinel process holds a superuser's password or connects as one:

| Login | Used by | Can | Password in |
| --- | --- | --- | --- |
| `sentinel_app` | `web`, `alert-engine`, `notifier`, `domain-verifier`, `maintenance` | read and write the application's rows | `.env` (`SENTINEL_DB_PASSWORD`) |
| `sentinel_migrate` | `migrate` | change the schema, as `sentinel_owner` | `.env.migrate` (`SENTINEL_DB_MIGRATE_PASSWORD`) |
| bootstrap superuser | `db`, and the operator through `docker compose exec db` | everything | `.env.bootstrap` (`POSTGRES_PASSWORD`) |

Compose gives each password to its own service only. `.env` is the
environment of `web`, `migrate` and the workers, so it must not hold the other two:
`.env.migrate` is read by `migrate` alone, and `.env.bootstrap` by Compose
alone, to configure `db`. `migrate` does not get `SENTINEL_DB_PASSWORD`, and
`web` and the workers do not get `SENTINEL_DB_MIGRATE_PASSWORD`, even
when `.env` has them.
Every Sentinel process refuses to start with a password that is not its own,
and with `SENTINEL_DB_ROLES` unset or `legacy` while a password of the
separate logins is set. The provisioning of the logins needs the bootstrap
superuser and is the operator's: `scripts/postgres-roles.sh` runs it in the
`db` container, over its local socket, without the bootstrap password.

The separate logins are supported on a PostgreSQL cluster of Sentinel's own
only: the `db` service of this Compose project. PostgreSQL roles belong to the
whole cluster, so a shared or external cluster is not supported in this mode.
Provisioning, `scripts/postgres-roles.sh status` and every start refuse a
cluster that holds another database (besides Sentinel's, `postgres`,
`template0` and `template1`) or another role (besides the bootstrap
superuser, the three logins' roles and PostgreSQL's own `pg_` roles), and
name what they found. This is a compatibility check only: it says nothing
about how the cluster was created or what a superuser has done in it.

A start then goes: `db` healthy; `migrate` logs in (it cannot until the logins
are provisioned), checks the roles before it runs anything, applies the
migrations and checks the roles again. The checks are those of
`scripts/postgres-roles.sh status`, but the passwords (which only the
superuser may read), in a session PostgreSQL keeps read-only: what each role
may do, as PostgreSQL decides it, through `PUBLIC` and role memberships too,
grant options included, on every object of the application's database and of
what the cluster shares (databases, tablespaces, parameters); the system
catalogs only beyond what every role may read in them. Another database's objects cannot be seen from
this one, so the logins may not connect to any other database. `web` starts
only when that succeeded, checks the same again, and serves. Any failure
stops the start, with a message that names the database, the object, the
privilege and who holds it (`PUBLIC`, or a role), never a password; nothing
is revoked for you.

`django_migrations` records which migrations ran, and so decides the schema
changes `migrate` makes: `sentinel_app` may only read it. `migrate` creates it
in a transaction that also takes away the `INSERT`, `UPDATE` and `DELETE` the
owner's default privileges give every new table, so it is never committed
writable for `sentinel_app`. Should `sentinel_app` be able to write it
anyway, by a grant to it, to `PUBLIC`, on a column or through a role, neither
service starts and no migration runs, not even `manage.py migrate` run by
hand (it checks before anything else). Revoke it yourself, as
`scripts/postgres-roles.sh status` names it: `apply` changes nothing while
the roles differ from what it provisioned.

PostgreSQL itself must keep `sentinel_app` out of what it does not need: by
default every role may connect to every database, create temporary tables in
it and create large objects (`lo_creat`, `lo_create`, `lo_from_bytea`, and
psql's `\lo_import`, which calls them). Before the first provisioning, revoke
from `PUBLIC`, as the bootstrap superuser, `TEMPORARY` on every database,
`CONNECT` on every database but Sentinel's (`postgres` and `template1`), and,
in Sentinel's database, `EXECUTE` on those three functions (grant them back
to any other role of yours that needs them); `apply` refuses until then and
prints what is missing, and every start refuses should any of it come back.
Keep what `PUBLIC` held, to give it back should you not go on:

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' > public-grants.sql <<'SQL'
SELECT format('GRANT %s ON DATABASE %I TO PUBLIC;', privilege, datname)
  FROM pg_database, unnest(ARRAY['CONNECT', 'TEMPORARY']) privilege
 WHERE datallowconn AND has_database_privilege('public', oid, privilege);
SELECT format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC;', oid::regprocedure)
  FROM pg_proc WHERE prosrc IN ('be_lo_creat', 'be_lo_create', 'be_lo_from_bytea')
   AND has_function_privilege('public', oid, 'EXECUTE');
SQL
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<'SQL'
SELECT format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', datname)
  FROM pg_database WHERE datallowconn \gexec
SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', datname)
  FROM pg_database WHERE datallowconn AND datname <> current_database() \gexec
REVOKE EXECUTE ON FUNCTION pg_catalog.lo_creat(integer), pg_catalog.lo_create(oid),
    pg_catalog.lo_from_bytea(oid, bytea) FROM PUBLIC;
SQL
```

Grants to `PUBLIC` elsewhere in Sentinel's database stop the start as well,
since they reach `sentinel_app` too: on another schema, its tables, views,
sequences or functions, on large objects, foreign-data wrappers and
servers, tablespaces and parameters, and on the system catalogs beyond what
initdb gave. Revoke them, or move what needs them to another database. Only
what initdb made counts as PostgreSQL's own: an object created later in
`pg_catalog` or `information_schema` is treated like any other, and nothing
created after initdb that runs code (a function, cast, operator, type,
extension and the like) may be in Sentinel's database at all, granted or
not; install such tools in another database. `apply` checks all of this
before it changes anything, and again at its end.

Revoking `CONNECT` keeps new sessions out of the other databases but ends
none: a session of `sentinel_app` or `sentinel_migrate` still open in one
stops the start, and `apply` and `status` refuse, naming each one (database,
pid, login, state) with the statement that would end it. Nothing ends it for
you. Find out what each is, then end it yourself, as the bootstrap
superuser, and run the check again:

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT pid, usename, datname, state, backend_start, query
  FROM pg_stat_activity
 WHERE usename IN ('sentinel_app', 'sentinel_migrate') AND datname <> current_database();
SQL
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT pg_terminate_backend(<pid>)"'
scripts/postgres-roles.sh status
```

`apply` reads what the cluster holds before it changes anything, and acts
on one of three states:

- **A, first activation:** none of the three roles and no record of an
  activation. `apply` creates the roles, their privileges and the record
  (schema `sentinel_restricted`, owned by the bootstrap superuser, open to no
  one, naming this database and the three roles), all at once.
- **B, activated:** the three roles and the record of their activation, as
  `apply` left them. `apply` checks everything first, then sets the
  passwords, and changes nothing else: run it again to rotate the passwords
  (new values in `.env` and `.env.migrate`), or with the same files to no
  effect.
- **C, anything else:** some of the roles only, roles without the record or
  the record without them, a record that names another database or other
  roles (a role dropped and created again, a database restored elsewhere), or
  in B anything that differs from what `apply` provisioned. `apply`,
  `scripts/postgres-roles.sh status` and every start refuse, name what they
  found, and change nothing; `apply` never takes over a role it did not
  create. Undo what differs by hand, in a maintenance window, as `status`
  names it; when roles or the record are missing, partial or another
  activation's, rebuild instead (the way back below).

`apply` is one transaction. When `scripts/postgres-roles.sh apply` does not
print `committed`, it says what happened: it refused, or stopped before its
`COMMIT`, and nothing changed (`nothing was committed`: still A, or B with the
old passwords); or the connection broke at its very end, after the `COMMIT`
(`the database is provisioned`). Running `apply` again, with the same files,
is safe in both cases.

#### A new installation

Follow [Configure](#1-configure) with the secrets in `.env`
([Secrets in .env](#secrets-in-env), `SENTINEL_POSTGRES_INITIALIZE=true`
included): once the database password is set, here in `.env.bootstrap`, the
`init` service creates no secrets and does not authorize the new database, so
`DJANGO_SECRET_KEY` and `AGENT_TOKEN_PEPPER` must be in `.env`. Then give each
login its own secret, with
the bootstrap password in its own file instead of `.env`:

```bash
secret() { python3 -c 'import secrets; print(secrets.token_urlsafe(50))'; }
umask 077
printf 'POSTGRES_PASSWORD=%s\n' "$(secret)" > .env.bootstrap
printf 'SENTINEL_DB_MIGRATE_PASSWORD=%s\n' "$(secret)" > .env.migrate
sed -i.bak '/^POSTGRES_PASSWORD=/d' .env && rm .env.bak
cat >> .env <<EOF
SENTINEL_DB_ROLES=separate
SENTINEL_DB_PASSWORD=$(secret)
SENTINEL_BOOTSTRAP_ENV_FILE=.env.bootstrap
SENTINEL_MIGRATE_ENV_FILE=.env.migrate
EOF
```

Start the database alone, revoke temporary tables from `PUBLIC` (above),
provision the logins, then start everything:

```bash
scripts/postgres-preflight.sh
docker compose up -d --wait db
scripts/postgres-roles.sh apply       # expected: postgres-roles: apply: committed
docker compose up -d --build
docker compose ps --all               # migrate exited (0), db and web healthy
```

Continue with [Start](#2-start) from `createsuperuser`.

#### An existing installation

The tables of an existing installation belong to the bootstrap superuser;
`apply` hands them to `sentinel_owner` in the same transaction that creates
the logins. Plan a short maintenance window: the application (`web`,
`alert-engine`, `notifier`, `domain-verifier` and `maintenance`) stays stopped from step 1 to step 4. Nothing here touches the database volume: never add `--volumes`
to a Compose command, and leave `SENTINEL_POSTGRES` in `.env` as it is (an
installation still on PostgreSQL 16 stays on it).

If the secrets were created on the first start (`./secrets`), first put the
database password in `.env` as `POSTGRES_PASSWORD`
(`sudo cat secrets/postgres_password`) and delete
`secrets/postgres_password`: with the separate logins no Sentinel container
may hold the superuser's password, and every Sentinel process refuses to start
while that file exists. The steps below then move it on to `.env.bootstrap`.

1. Back up the database (see [Backups](#backups)) and copy `.env`. Stop the
   application (`apply` refuses while it is connected):

   ```bash
   cp .env env.legacy.backup
   docker compose stop web alert-engine notifier domain-verifier maintenance
   ```

2. Move the bootstrap password, unchanged, out of `.env` into
   `.env.bootstrap` (a different value would only recreate the `db` container;
   the superuser keeps the password it has), and add the two logins:

   ```bash
   secret() { python3 -c 'import secrets; print(secrets.token_urlsafe(50))'; }
   umask 077
   grep '^POSTGRES_PASSWORD=' .env > .env.bootstrap
   printf 'SENTINEL_DB_MIGRATE_PASSWORD=%s\n' "$(secret)" > .env.migrate
   sed -i.bak '/^POSTGRES_PASSWORD=/d' .env && rm .env.bak
   cat >> .env <<EOF
   SENTINEL_DB_ROLES=separate
   SENTINEL_DB_PASSWORD=$(secret)
   SENTINEL_BOOTSTRAP_ENV_FILE=.env.bootstrap
   SENTINEL_MIGRATE_ENV_FILE=.env.migrate
   EOF
   ```

3. Keep and revoke what `PUBLIC` holds (above, `public-grants.sql`), then
   provision. The first `apply` refuses and lists the tables to hand over;
   run it again with them:

   ```bash
   scripts/postgres-roles.sh apply
   scripts/postgres-roles.sh apply --adopt-table <table> --adopt-table <table> ...
   ```

4. Start, and check:

   ```bash
   scripts/postgres-preflight.sh
   docker compose up -d
   docker compose ps --all            # migrate exited (0), db, web and alert-engine healthy
   scripts/postgres-roles.sh status   # expected: postgres-roles: status: verified
   curl -fsS http://127.0.0.1:8000/health/ready/
   ```

Going back, as long as nothing was committed (`apply` never printed
`committed`, and when it failed it said `nothing was committed`): restore
`env.legacy.backup` as `.env`, remove `.env.migrate` and `.env.bootstrap`,
give `PUBLIC` back what step 3 took, and start again:

```bash
cp env.legacy.backup .env
rm .env.migrate .env.bootstrap
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' < public-grants.sql
scripts/postgres-preflight.sh
docker compose up -d
```

Should you be unsure whether it committed, ask the database (`f`: nothing was
committed, `t`: the logins are provisioned):

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' <<'SQL'
SELECT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'sentinel_restricted');
SQL
```

Once it has committed, the superuser login is refused for good in this
cluster: go on from step 4 (`apply` again first, if it was cut short). The way
back to one superuser login is then a new cluster, which
`sentinel/database.py` describes; the volume of this one stays as it is.
To move the data of an installation into a new, dedicated cluster of separate
logins, verified and without touching the old one, see
[Recover the data of an installation into a new cluster](#recover-the-data-of-an-installation-into-a-new-cluster).

#### Recover the data of an installation into a new cluster

To bring the data of an existing installation (one superuser login, or the
separate logins) into a new, dedicated cluster that is provisioned like
[a new installation](#a-new-installation), use `python3 -m sentinel.recovery`.
Only data crosses: roles, ownership, privileges and the schema of the old
database are never imported; the new cluster has the ones `apply` and the
`migrate` service made. The old database is never changed: its sessions are
read-only (`export` never writes, `verify-source` proves it), and the old
Compose project, its volume and its `.env` stay as they are. Nothing of the
new installation is published until every check has passed: from the first
change on, a record in the new database that only `sentinel_owner` can change
makes `web` and `migrate` refuse to start on it, however they are started,
until `activate` admits it.

The new cluster may be of the same or a newer PostgreSQL major version than
the old one (the dump is read by the new container's `pg_restore`), never an
older one. Both installations must run the same release: their migration
histories are compared as pairs `(app, name)`, whatever their ids, times and
order, and any difference is refused (update after the recovery).

**What each command does**

| Command | Runs on | Does |
| --- | --- | --- |
| `export` | the old installation | reads it (manifest, a data-only dump of schema `public` without `django_migrations`, the manifest again) into a private bundle directory |
| `verify-source` | the old installation | checks that it is still exactly what the bundle was made from; with `--work` it records the finding, which `activate` requires |
| `import` | the new installation, before `web` has ever run | checks, restores the data in one transaction as `sentinel_app` (no superuser, no `--disable-triggers`, foreign keys enforced), sets the sequences as `sentinel_owner` through `sentinel_migrate`, verifies; `--bundle-sha256` pins the bundle |
| `activate` | the new installation | refuses unless the import verified the destination, the bundle is the one imported and `verify-source` recorded the old database unchanged; checks the destination again (login, trust, migrations, tables and schema, every row, the sequences, no session of the application); only then runs `docker compose up --detach --wait` |

`import` stops at the first check that fails, names it, and rejects the
destination. The checks, in order:

| Check | Fails when |
| --- | --- |
| `bundle` | the dump is not the one exported (SHA-256), or the old database it was taken from is unsound (a row with no parent, a sequence behind its column or exhausted), has tables outside schema `public` or large objects |
| `destination.login` | the restore would run as a superuser, or not as `sentinel_app` |
| `destination.trusted` | the checks of every start of `web` (those of `scripts/postgres-roles.sh status`, but for the password verifiers) fail: the cluster is not Sentinel's own, or its roles, their record or their privileges differ from what `apply` left |
| `destination.idle` | any other session of `sentinel_app` or `sentinel_migrate` is connected (a session that is just ending is waited for, up to 3 seconds) |
| `destination.manifest` | the destination's database changed while it was read |
| `migrations` | the `(app, name)` pairs of the two `django_migrations` differ |
| `tables`, `schema` | the tables, columns, constraints or sequences differ, or a column is `GENERATED ALWAYS` |
| `destination.fresh` | the new database holds data of its own, or was emptied by an attempt that did not finish: a destination is used once |
| `dump.toc` | the dump is unreadable, or does not hold the data of exactly the application's tables and nothing else |
| `restore.clear`, `restore.data`, `restore.sequences` | the rows the migrations seeded could not be replaced; the restore failed (one transaction: it leaves none of the data); a sequence could not be set |
| `verify.data` | a table has other rows than the old one (count, and a fingerprint of every row) |
| `verify.integrity` | a foreign key has a row with no parent, or a constraint is not validated, or the schema moved |
| `verify.sequences` | a sequence would not give next what the old one would (`last_value` and `is_called` are read together: the value after the last one given, or the one to give if none was), or its next value is not beyond the largest in its column and within its maximum |
| `verify.trusted` | the destination is not as trusted as before, or the record of the migrations changed |

Every manifest reads each row once, to fingerprint it: `export` reads the old
database twice (before and after the dump), `import` reads the new one before
and after the restore, and `activate` once more. On a large database that is
minutes of reading on top of the dump and restore; measure it on a copy, and
size the maintenance window by it.

Exit status: `0` done; `1` rejected (a check failed) or refused (`activate`
lacks what it needs: nothing was started and the destination is not rejected
by it); `3` failed for another reason (a program could not run, a connection
broke, a directory exists, a record is malformed). The old installation is
never touched, by any status. Up to `dump.toc` a rejection leaves the
destination as it was: once the cause is fixed, `import` can be run again on it,
with a new `--work` directory. From `restore.clear` the destination is used,
and is made again.

**1. Prepare the new installation, while the old one runs**

Take the same release into a directory of its own (its Compose project, volume
and network take their names from it; set `COMPOSE_PROJECT_NAME` in its `.env`
should two directories share a name). `OLD` and `NEW` stand for the two
project directories:

```bash
OLD=/opt/ssphere-sentinel
NEW=/opt/ssphere-sentinel-new
git -C "$OLD" rev-parse HEAD                   # the release the old one runs
git clone https://github.com/alxgls21/ssphere-sentinel.git "$NEW"
git -C "$NEW" checkout "$(git -C "$OLD" rev-parse HEAD)"
cd "$NEW"
```

Configure it as in [1. Configure](#1-configure) (`SENTINEL_POSTGRES_INITIALIZE=true`
included) and give each login its own secret in `.env.bootstrap`, `.env` and
`.env.migrate` as in [A new installation](#a-new-installation): new secrets for
the database and its logins, but the same `DJANGO_SECRET_KEY`,
`AGENT_TOKEN_PEPPER` and application settings as the old `.env`, so that the
agents' tokens and the sessions keep working. Then provision, and migrate,
without starting `web`:

```bash
scripts/postgres-preflight.sh
docker compose build
docker compose up -d --wait db
# revoke from PUBLIC as above (keep public-grants.sql), then:
scripts/postgres-roles.sh apply          # expected: postgres-roles: apply: committed
docker compose run --rm migrate          # creates the tables, as sentinel_owner
scripts/postgres-roles.sh status         # expected: postgres-roles: status: verified
```

Never `docker compose up` the whole stack here: the application must not run
on the new database before the recovery has been verified (`destination.idle`).
Remove `SENTINEL_POSTGRES_INITIALIZE` from `.env` once the database exists.

**2. Maintenance window: stop the old application and export**

Agents keep queueing network measurements while the application is stopped
(see [operations.md](operations.md)). Stop the application in the old project,
so that nothing writes to the old database (and its `proxy`, which holds the
published port the new project takes), and read the database into a private
bundle:

```bash
docker compose --project-directory "$OLD" stop proxy web alert-engine notifier domain-verifier maintenance
umask 077
python3 -m sentinel.recovery export --compose-dir "$OLD" --bundle /var/backups/sentinel-recovery/bundle
```

Expected: `recovery: exported to ...; the old database was read, never
written`, then the bundle's SHA-256 (note it: `import` can pin the bundle with
it, which matters if the bundle travels). If the export reports that the old database changed while it was
read, the application was still running or something else wrote to it: stop it and run
`export` again (a failed export leaves no bundle). The bundle holds the data
of the old database, password hashes and agent token hashes included: keep it
private, as the dump of [Backups](#backups), and remove it once the recovery
is done. If the export says the old database is not sound, `import` will
refuse it; repair the data of the old installation and export again.

**3. Import and verify**

```bash
python3 -m sentinel.recovery import --compose-dir "$NEW" \
    --bundle /var/backups/sentinel-recovery/bundle --bundle-sha256 <sha256 export printed> \
    --work /var/backups/sentinel-recovery/work
```

Each check prints `recovery: <check>: passed`. On success the last line is
`recovery: VERIFIED: the destination holds exactly the data of the old
database; nothing is started until it is activated`, and `work/state.json`
says `verified`. The application has not run.

**4. Check the old one is unchanged, then activate**

Statistics are not part of a dump: collect them, then check that the old
database is still what was exported and start the new stack:

```bash
docker compose --project-directory "$NEW" exec -T db sh -c 'vacuumdb -U "$POSTGRES_USER" -d "$POSTGRES_DB" --analyze-only'
python3 -m sentinel.recovery verify-source --compose-dir "$OLD" \
    --bundle /var/backups/sentinel-recovery/bundle --work /var/backups/sentinel-recovery/work
python3 -m sentinel.recovery activate --compose-dir "$NEW" --work /var/backups/sentinel-recovery/work
curl -fsS http://127.0.0.1:8000/health/ready/
```

`verify-source` must say `the old database is exactly what was exported`, and
records it in the work directory: `activate` refuses to start anything without
it, so a restarted old `web` that took writes after the export cannot be
overlooked (export again, then). `activate` checks the destination again (the
login, trust, migrations, tables and schema, every row, the sequences and that
no session of the application is connected), refuses anything but a verified
work directory and the bundle that was imported, records `activating`, and
then starts the stack; `recovery: ACTIVATED` is the last line. Point the TLS front
end at the new project's port (the old `proxy` is stopped and its port free),
sign in to the console, confirm that servers, their history and
the network targets are there and that agents report again.

**If `activate` does not complete**

When it prints `docker compose up did not complete`, the stack may be partly
up and `web` may already be serving and writing: the work directory says
`activating`. Look at `docker compose --project-directory "$NEW" ps` and the
logs, fix the cause, and run `activate` again: it only starts the stack again,
without the checks. Never remove this destination's volume, nor `down
--volumes` in `$NEW`, once the application has run on it: the data it accepted
is in that database only. To go back instead, see Rollback.

**If a check fails**

The message names the check (`recovery: REJECTED: <check>: <what>`). The
destination is rejected and is not started, whatever the check, and the old
installation is as it was. Up to `dump.toc` nothing in the destination
changed: fix the cause and run `import` again, with a new `--work` directory.
From `restore.clear` it is used: make a new destination and run `import`
again with the same bundle (while the old database has not changed:
`verify-source`), a new `--work` directory, and a database that was not used:

```bash
cd "$NEW"
docker compose down --volumes            # only NEW: the old project is another directory
# then step 1 again: preflight, up -d --wait db, revoke from PUBLIC, apply, run --rm migrate
```

Never run `--volumes` in `$OLD`. A `restore.data` failure leaves none of the
data, since the restore is one transaction, but the rows the migrations seeded
are already replaced and a destination is used once; a killed `import` leaves
`state.json` at `restoring` and the same rule. A `bundle` rejection means exporting
again (a bundle that was altered, or an old database that is not sound).
When the two installations differ (`migrations`, `tables`, `schema`), start
the old one again (`docker compose --project-directory "$OLD" up -d`: every
service step 2 stopped), take both to the same release, and start over.

**Rollback**

At any point until you have chosen to keep the new installation: stop the new
stack (`docker compose --project-directory "$NEW" down`, without `--volumes`)
and start the old one (`docker compose --project-directory "$OLD" up -d`, which
starts `web` and the workers again: `start web` would leave the
others stopped). The old project, its database volume and its `.env` were
never changed, so it starts exactly as it was when it was stopped; whatever the new installation
accepted since then is not in it. Remove the old project's volume only once a
backup of the new database has been restored elsewhere and checked.

#### Operating it

* Management commands run in `web` (`docker compose exec web python manage.py
  ...`), with its login: the retention commands, `createsuperuser` and
  `clearsessions` need nothing more. Schema changes go through the `migrate`
  service.
* `manage.py dbshell` is disabled. Use psql in the `db` container.
* New passwords for the two logins: change them in `.env` and `.env.migrate`,
  stop the application (`docker compose stop web alert-engine notifier domain-verifier maintenance`), run
  `scripts/postgres-roles.sh apply`, then `docker compose up -d`.
* Keep `.env.bootstrap` and `.env.migrate` private (`chmod 600`) and back them
  up with `.env`. Compose reads `.env.bootstrap` on every command, so it stays
  on the host; no Sentinel container receives it, but the `db` container's
  configuration (`docker inspect`) shows it, as it always has.

### Backups

`pg_dump` produces a consistent snapshot while the server runs:

```bash
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
    > "sentinel-$(date +%Y%m%d-%H%M%S).dump"
```

Restore into the existing database (stops the application meanwhile):

```bash
docker compose stop web alert-engine notifier domain-verifier maintenance
docker compose exec -T db sh -c \
    'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --single-transaction --exit-on-error' \
    < sentinel-<timestamp>.dump
scripts/postgres-preflight.sh
docker compose up -d
```

The restore is one transaction and stops at the first error: if it fails, it
changes nothing (the database is as it was before it began). Start the
application only when it ended without an error.

Use `docker compose up -d` to start the application again, not
`docker compose start web`: `start` waits for the exited `migrate` container,
and fails (older Compose releases wait indefinitely) when it no longer exists,
for example after `docker container prune`.

Schedule the dump (for example daily from cron), copy it off the host and test a restore regularly.
Dumps contain hashes of account passwords and agent tokens and all monitoring
data: store them encrypted with restricted access. Also back up `.env` (and
`.env.tunnel`, and the `./secrets` directory of an installation whose secrets
were created on its first start) separately and securely; without
`AGENT_TOKEN_PEPPER` every agent token must be regenerated, and without the
database password the database does not open. The files of `./secrets` belong
to UID 10001: keep their owners and modes,

```bash
sudo tar -czpf sentinel-secrets.tar.gz secrets      # back up
sudo tar -xzpf sentinel-secrets.tar.gz              # restore, in the installation's directory
```

The `init` service refuses to start a database whose secrets are missing
(`the database exists, but /run/sentinel/secrets holds none of its secrets`),
or only some of them: restore the directory, never let new secrets be made
for an existing database.

The database volume (`postgres18_data`, or `postgres_data` on an installation
that still runs PostgreSQL 16) must survive upgrades. `docker compose down`
keeps it; `docker compose down --volumes` deletes the database.

### PostgreSQL versions

| | New installation | Existing installation |
| --- | --- | --- |
| Image | `postgres:18-alpine` | `postgres:16-alpine` |
| Volume | `postgres18_data`, mounted at `/var/lib/postgresql` | `postgres_data`, mounted at `/var/lib/postgresql/data` |
| Selected by | `SENTINEL_POSTGRES=18`, the line `.env.example` contains | no `SENTINEL_POSTGRES` line in `.env` (or `SENTINEL_POSTGRES=16`) |

Both are supported. The image, the volume and the mount of each major version
are defined together in `deploy/postgres/postgres-<version>.yml`, and
`SENTINEL_POSTGRES` only chooses the file, so they cannot be combined wrongly.
A value without a file (for example `17`) stops Compose with a "no such file"
error before anything is started.

PostgreSQL 18 stores its cluster in a directory named after the major version
(`/var/lib/postgresql/18/docker`) below a single mount point, which is what lets
a later major upgrade use `pg_upgrade`. A PostgreSQL 18 container started on a
PostgreSQL 16 volume refuses to initialise it and exits with an error that
names the old data; PostgreSQL 16 cannot read a PostgreSQL 18 cluster at all.
The refused start may leave an empty `18/docker` directory in the volume. It is
harmless and can be removed.

To see which version an installation runs:

```bash
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SHOW server_version"'
```

#### Initialization guard

The PostgreSQL 18 service starts an existing cluster without any setting, but
it creates an empty database only when `SENTINEL_POSTGRES_INITIALIZE=true` is
set. A new installation sets it for its first start (the line is in
`.env.example`, commented out on purpose: copying the version line into an
existing installation must not carry the authorization along) and so does step
2 of the migration below. Without it the container exits with a message and
nothing is initialized. Remove the line once the database exists.

A new installation whose secrets are created on its first start
([Settings](#settings)) needs no such line: the `init` service authorizes the
database when it creates the secrets, which it only does when there is neither
a database nor a secret, and withdraws the authorization at the next start,
once the database exists.

#### Preflight check

`scripts/postgres-preflight.sh` compares the version `SENTINEL_POSTGRES`
selects with the database volumes Docker has for the project, using only
`docker compose config`, `docker volume ls` and `docker volume inspect`. It
never creates, changes or removes a volume and does not read database files.
Run it from the project directory, in the environment you run `docker compose`
in, before starting the stack:

| Volumes that exist | Selected | Result |
| --- | --- | --- |
| none | 16 or 18 | OK: a new installation |
| PostgreSQL 16 only | 16 | OK: existing installation |
| PostgreSQL 16 only | 18 | **Refused**: it would create an empty database next to your data. `--migrate` authorizes it for step 2 of the migration only |
| PostgreSQL 18 only | 18 | OK: existing installation |
| PostgreSQL 18 only | 16 | **Refused**: it would create an empty PostgreSQL 16 database |
| both | 16 or 18 | **Ambiguous** (exit status 2): one volume is a copy kept for rollback. `--confirm <version>`, equal to the selected one, says which database you mean to start |

Exit status: 0 safe, 1 refused, 2 ambiguous, 3 the state could not be
determined (Docker not reachable, configuration that does not resolve).
Switching versions is only possible through the migration or the rollback
below, which call it with `--migrate` and `--confirm`.

#### What these checks cannot guarantee

Compose has no hook that could make `docker compose up` run the preflight, so
**starting the stack directly with `docker compose up` is not guaranteed safe
against every wrong version switch.** In particular:

- With both volumes present, nothing stops `docker compose up` from starting
  PostgreSQL 16 on the old volume after a completed migration: it would serve
  the data as it was before the migration. Only the preflight and
  `SENTINEL_POSTGRES` staying in `.env` prevent it.
- With only the PostgreSQL 18 volume present, selecting 16 creates an empty
  PostgreSQL 16 database.
- Authorization given in `.env` is honoured: if `SENTINEL_POSTGRES=18` and
  `SENTINEL_POSTGRES_INITIALIZE=true` are both added to an existing
  PostgreSQL 16 installation, an empty PostgreSQL 18 database is created next
  to the old one (your data stays in the old volume, `SENTINEL_POSTGRES` back
  out of `.env` returns to it).
- A volume that exists is taken to hold a database, whatever it contains. A
  refused first start leaves an empty volume behind (Compose creates it before
  the container refuses); the preflight then reports it as an installation.
  Check that it is empty before removing it (`docker run --rm -v <volume>:/v:ro
  postgres:18-alpine ls -A /v`), and only then `docker volume rm <volume>`.
- The preflight does not look inside volumes, so it cannot tell a healthy
  database from a damaged one. Restore tests and the checks in the migration
  procedure do.

### Moving an existing installation to PostgreSQL 18

Dump the database, restore it into a new PostgreSQL 18 volume and keep the
PostgreSQL 16 volume untouched until the new database has proved itself. Plan
a maintenance window: monitoring data is not collected while the application
is stopped (agents keep queueing network measurements, see
[operations.md](operations.md)), and the length of the window is the time to
dump and restore the database, which you can measure on a copy. Check that the
host has room for the dump plus a second copy of the database.

The CI pipeline rehearses this procedure on every change
(`.github/scripts/postgres-upgrade-e2e.sh`); still, run it on a copy of your
data first if you can.

**1. Stop the application, back up and record what to compare**

```bash
cd /opt/ssphere-sentinel
git checkout <tag>                 # a release that includes PostgreSQL 18 support
docker compose build
scripts/postgres-preflight.sh      # expected: existing PostgreSQL 16 installation
docker compose stop web alert-engine notifier domain-verifier maintenance

docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
    > sentinel-pg16.dump
docker compose exec -T db sh -c 'pg_restore --list' < sentinel-pg16.dump > /dev/null && echo "dump is readable"

docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' > counts-pg16.txt <<'SQL'
SELECT table_name || ' ' || (xpath('/row/c/text()',
    query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY 1;
SQL

cp .env env.pg16.backup
```

Copy `sentinel-pg16.dump`, `counts-pg16.txt` and `env.pg16.backup` somewhere
safe (the dump contains password hashes and agent token hashes, see
[Backups](#backups)). Do not continue until the dump is readable and the count
file is not empty.

**2. Start an empty PostgreSQL 18 database on a new volume**

Stop the stack without `--volumes`, select PostgreSQL 18 and authorize it to
create the empty database it will be restored into:

```bash
docker compose down                # never add --volumes here
cat >> .env <<'EOF'
SENTINEL_POSTGRES=18
SENTINEL_POSTGRES_INITIALIZE=true
EOF

scripts/postgres-preflight.sh --migrate    # expected: migration authorised
docker compose up -d --wait db     # only the database, not the application
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SHOW data_directory"'
# expected: /var/lib/postgresql/18/docker
```

Do not start `web` yet: it would create the tables the restore is about to
create.

**3. Restore and verify**

```bash
docker compose exec -T db sh -c \
    'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --single-transaction --exit-on-error' \
    < sentinel-pg16.dump
docker compose exec -T db sh -c 'vacuumdb -U "$POSTGRES_USER" -d "$POSTGRES_DB" --analyze-only'

docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' > counts-pg18.txt <<'SQL'
SELECT table_name || ' ' || (xpath('/row/c/text()',
    query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY 1;
SQL
diff counts-pg16.txt counts-pg18.txt && echo "row counts are identical"
```

The restore runs in one transaction and stops at the first error, so a failure
leaves the new database empty. Statistics are not part of a dump, hence the
`vacuumdb --analyze-only`.

**4. Start the application and check it**

The database exists now, so take the authorization back (the `db` container is
recreated once) and confirm the database to start; both volumes exist, so the
preflight asks for the confirmation:

```bash
sed -i.bak '/^SENTINEL_POSTGRES_INITIALIZE=/d' .env && rm .env.bak
scripts/postgres-preflight.sh --confirm 18
docker compose up -d --wait
docker compose exec web python manage.py migrate --check
curl -fsS http://127.0.0.1:8000/health/ready/
```

Sign in to the console, and confirm that servers, their history
and the network targets are there and that agents report again.

**Rollback**

While the PostgreSQL 16 volume (`<project>_postgres_data`, see
`docker volume ls`) exists, the previous state is one step away:

```bash
docker compose down
cp env.pg16.backup .env            # without the SENTINEL_POSTGRES line
scripts/postgres-preflight.sh --confirm 16
docker compose up -d
```

This starts PostgreSQL 16 on its original volume, exactly as it was when the
application was stopped in step 1. Anything the PostgreSQL 18 database
accepted after that point is not in it: a PostgreSQL 18 dump cannot be
reliably restored into PostgreSQL 16, so decide within the verification
period. If the restore itself failed, the same rollback applies and nothing
has been lost.

**Afterwards**

Keep the PostgreSQL 16 volume and the dump for as long as you want a way back,
for example until backups of the new database have been taken and restored
successfully on a test host. Remove the old volume only then, by hand
(`docker volume rm <project>_postgres_data`); nothing in this repository
deletes it. Until it is gone both volumes exist and the preflight needs
`--confirm 18` on every run; afterwards it recognises the installation by
itself. From now on keep `SENTINEL_POSTGRES=18` in `.env`: removing it points
the service back at the PostgreSQL 16 volume, and with both volumes present
nothing but the preflight would stop `docker compose up` from starting it.

### Retention

The `maintenance` service runs the cleanups by itself, when it starts and then
once a day, each with the retention its setting gives (see "Data retention and
history" in the README); nothing needs to be scheduled. `docker compose logs
maintenance` shows what each run removed. To run them at once:

```bash
docker compose exec -T maintenance python manage.py run_maintenance --once
```

One at a time, with `--dry-run` or `--days` to see or change what a single run
removes: `purge_network_measurements`, `purge_absent_docker_containers`,
`purge_snmp_data`, `purge_telemetry_samples`, `purge_incidents`,
`purge_notifications`, `purge_audit_entries` and Django's `clearsessions`
(`docker compose exec -T web python manage.py <command>`). A native
installation runs `python manage.py run_maintenance` as a service of its own,
or `run_maintenance --once` daily from cron.

`purge_audit_entries` removes entries of the console's audit trail
(**Settings → Audit log**) older than `SENTINEL_AUDIT_RETENTION_DAYS` (default
365, between 30 and 3650), in batches; nothing else ever removes or changes an
entry. Keep it as long as your records policy asks: the trail is the record of
who changed what in the console.

`purge_incidents` removes incidents that ended more than
`SENTINEL_INCIDENT_RETENTION_DAYS` ago (default 365, at least 7), with their
history and what is left of their email records; incidents still open, or with
an email still to be sent, are never removed.
`purge_notifications` removes the record of emails sent, failed or not sent
(incident emails, and test emails asked for in the console) more than
`SENTINEL_NOTIFICATION_RETENTION_DAYS` ago (default 90), sooner than
their incident unless you set it as long. It first gives up the emails not sent
within `SENTINEL_NOTIFICATION_MAX_AGE_HOURS` that no notifier is sending (with
the notifier stopped for good, nothing else would); emails still to be sent
stay.

`clearsessions` removes expired web sessions (every console sign-in creates one).
If the server is on the internet, rate-limit `POST /api/v1/console/auth/login/`
in the front end (Cloudflare rate limiting rules or WAF): the in-app sign-in
throttle limits password guessing per account, not the load a flood of
attempts puts on the server.

### Resources

The defaults suit small installations (two Gunicorn workers, about 60 MB
each). Set `WEB_CONCURRENCY` in `.env` for more workers. To cap memory, add a
`deploy.resources.limits.memory` entry to the services in a
`compose.override.yml`.

Secret rotation, troubleshooting and known limitations:
[operations.md](operations.md) and [security.md](security.md).
