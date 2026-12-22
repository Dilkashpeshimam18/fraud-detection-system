# Production Deployment Guide

Status: the production configuration (`docker-compose.prod.yml`, `docker/caddy/Caddyfile`)
has been **validated locally** in a disposable stack (`-p fraud-it`, its own volumes and
ports): all services healthy, HTTPS through the proxy with Caddy's internal CA on
`api.localhost` / `app.localhost`, API key enforcement, `/metrics` blocked, the dashboard
behind basic auth with security headers, a browser end-to-end run of every dashboard page
through the proxy, predictions persisted, Prometheus scraping and Grafana, and data
surviving a full container re-creation. **No cloud deployment has been performed**: no
public DNS name, Let's Encrypt certificate, firewall or server was available. Steps marked
*(not verified here)* depend on them.

## 0. Production architecture

```text
 Internet ──443/80──▶ proxy (Caddy) ──┬── API_DOMAIN ──▶ api:8000         X-API-Key required
                                      │                                   (except /api/v1/health),
                                      │                                   /metrics → 404
                                      └── APP_DOMAIN ──▶ frontend:3000    basic auth, CSP + headers
                                                          │
                                                          └─ /api/backend/* (server side) ──▶ api:8000
 Private network fraud-net only:  db:5432 · mlflow:5000 · prometheus:9090 · grafana:3000
 127.0.0.1 on the host (SSH tunnel): MLflow 5050 · Prometheus 9090 · Grafana 3030
```

- Only the proxy publishes ports. `db`, `api` and `frontend` have none; CI fails if they do.
- Two hostnames, two gates: machine clients use `API_DOMAIN` with the shared `X-API-Key`;
  people use `APP_DOMAIN` with basic auth. The dashboard's Next.js server talks to
  `api:8000` directly on the private network, so the API key is never needed by, sent to
  or stored in the browser or the frontend container.
- Caddy strips `Authorization` and any client `X-API-Key` before forwarding to the
  frontend, and the frontend proxy only allows `GET`/`POST`/`PATCH` on `/api/v1/*` paths
  (no `/metrics`, `/docs` or other hosts).
- Every container runs as non-root; the frontend additionally has a read-only root
  filesystem, `cap_drop: ALL` and `no-new-privileges`.

---

## 1. Recommended target

**One Linux VM running Docker Compose with the production override**, e.g. AWS EC2
`t3.large` / Lightsail, Azure B2ms, GCP e2-standard-2, or a Hetzner/DigitalOcean VPS:

| Requirement | Why |
|---|---|
| 2 vCPU, **8 GB RAM** (4 GB minimum) | MLflow ~0.7 GB, API ~0.3 GB + model, PostgreSQL, Grafana, Prometheus, headroom for drift runs |
| 40 GB+ SSD, monitored | Docker images ~2 GB; a full disk corrupts nothing outright but stops PostgreSQL writes |
| Ubuntu 24.04 LTS, Docker Engine + Compose v2.24+ | `!reset` / `!override` in the override file need Compose 2.24+ |
| DNS A record for the API domain | Caddy obtains a Let's Encrypt certificate automatically |
| Firewall: allow 22 (your IP only), 80, 443; deny everything else | PostgreSQL, MLflow, Prometheus, Grafana are never public |

Why not a managed platform first: the stack needs a stateful registry with its artifacts, a
database and monitoring in one private network. A single VM with Compose reuses the exact
configuration tested locally. When traffic or availability needs grow, move PostgreSQL to a
managed service (RDS / Cloud SQL / Azure Database, set `DATABASE_URL` and
`MLFLOW_BACKEND_STORE_URI`), the artifacts to object storage (MLflow
`--artifacts-destination s3://…`), and run several API containers behind a load balancer
(the API is stateless; Prometheus metrics are per process, hence one worker per container).

## 2. Images

CI (`.github/workflows/docker-build.yml`) publishes on every push to `main`:

```
ghcr.io/<owner>/fraud-detection-api:sha-<short-sha>
ghcr.io/<owner>/fraud-detection-mlflow:sha-<short-sha>
ghcr.io/<owner>/fraudguard-frontend:sha-<short-sha>
```

and for a tag `v1.2.3`: `1.2.3`, `1.2`, `latest`. GHCR owner names are lower-case. Packages
are private by default; on the server log in with a GitHub token that has `read:packages`
*(not verified here)*:

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u <github-user> --password-stdin
```

Pin `IMAGE_TAG` to an immutable `sha-…` or release tag, never `latest`, so a rollback is
"set the previous tag and `up -d`".

## 3. Server setup *(not verified here)*

```bash
git clone https://github.com/<owner>/fraud-detection-system.git /opt/fraud
cd /opt/fraud
cp .env.example .env && chmod 600 .env     # fill in every value (see below)
```

Production `.env` (in addition to the database/Grafana values):

```dotenv
API_IMAGE=ghcr.io/<owner>/fraud-detection-api
MLFLOW_IMAGE=ghcr.io/<owner>/fraud-detection-mlflow
FRONTEND_IMAGE=ghcr.io/<owner>/fraudguard-frontend
IMAGE_TAG=sha-abc1234
API_DOMAIN=fraud-api.example.com
API_KEY=<python -c "import secrets; print(secrets.token_urlsafe(32))">
APP_DOMAIN=fraudguard.example.com
APP_BASIC_AUTH_USER=analyst
APP_BASIC_AUTH_HASH='<output of caddy hash-password>'
PROXY_BIND=0.0.0.0
```

| Variable | Purpose |
|---|---|
| `FRONTEND_IMAGE` | dashboard image (same `IMAGE_TAG` as the others) |
| `API_DOMAIN`, `APP_DOMAIN` | public DNS names, both pointing at the server; they must differ. Caddy requests a Let's Encrypt certificate for each *(not verified here)* |
| `APP_BASIC_AUTH_USER`, `APP_BASIC_AUTH_HASH` | dashboard login. Create the hash without putting the password in shell history: `docker run --rm -it caddy:2.10-alpine caddy hash-password` (prompts). **Single-quote** the hash in `.env`: it contains `$` signs that Compose would otherwise expand |

Compose refuses to start when any of these is missing. Do not set `BACKEND_API_KEY` for
the frontend in this layout: it reaches the API inside the network, not through Caddy.

The data the API mounts read-only must be present on the server: `data/raw/creditcard.csv`
(drift reference) and `artifacts/final_test_results.json` (historical held-out results).
Copy them with `scp`; they are not in Git or in the images.

## 4. First start

```bash
C="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
$C pull
$C up -d --wait db mlflow     # waits until healthy: mlflow database/role and registry schema exist
```

Load the registry only after MLflow is healthy (an early run stops without writing: `relation "alembic_version" does not exist`). In production the database has no host port, so the migration runs
**inside** the network (this exact procedure was verified in the local production test):

```bash
# metadata: copy the local SQLite registry (scp mlflow.db to the server first)
$C run --rm --no-deps -v "$PWD/mlflow.db:/src/mlflow.db:ro" \
   -e MLFLOW_DB_HOST=db -e MLFLOW_DB_PORT=5432 -e MLFLOW_DB_PASSWORD \
   api python -m scripts.migrate_mlflow_registry --source-db /src/mlflow.db
# artifacts: copy mlruns/ into the mlflow-artifacts volume
$C run --rm --no-deps --user root -v "$PWD/mlruns:/src:ro" --entrypoint sh mlflow \
   -c 'cp -a /src/. /mlartifacts/ && chown -R mlflow:mlflow /mlartifacts && find /mlartifacts -type d -exec chmod 755 {} + && find /mlartifacts -type f -exec chmod 644 {} +'
```

(`-e MLFLOW_DB_PASSWORD` without a value passes it from the shell: `set -a; . ./.env; set +a`
first.) Alternatively restore a `pg_dump` of the `mlflow` database and the artifact archive
(section 7).

Then start everything and build the drift reference once:

```bash
$C up -d
$C ps                         # all healthy; migrate Exited (0)
$C exec api python -m scripts.run_drift_monitoring --build-reference
```

## 5. Verify

```bash
curl https://$API_DOMAIN/api/v1/health                                   # 200, model_loaded true
curl -o /dev/null -w '%{http_code}\n' https://$API_DOMAIN/api/v1/predictions   # 401 without key
curl -H "X-API-Key: $API_KEY" https://$API_DOMAIN/api/v1/monitoring/health
curl -o /dev/null -w '%{http_code}\n' -H "X-API-Key: $API_KEY" https://$API_DOMAIN/metrics  # 404
curl -o /dev/null -w '%{http_code}\n' https://$APP_DOMAIN/                     # 401 without login
curl -u "analyst:<password>" -o /dev/null -w '%{http_code}\n' https://$APP_DOMAIN/          # 200
curl -u "analyst:<password>" https://$APP_DOMAIN/api/backend/model                # champion, 0.345
```

Then open `https://$APP_DOMAIN` in a browser and confirm the header shows **Connected**.
In the browser's network tab, no request carries `X-API-Key`.

Locally these were verified with `API_DOMAIN=api.localhost`, `APP_DOMAIN=app.localhost`
(Caddy's internal CA, TLS 1.3) on ports 8480/8443, using `curl --resolve` and a headless
browser that ignored the local CA. Public certificate issuance was not tested. The containerised test suite can be pointed at the server's proxy:

```bash
INTEGRATION_BASE_URL=https://$API_DOMAIN INTEGRATION_API_KEY=$API_KEY pytest tests/integration
```

Only do that against a disposable environment: the suite writes predictions and alerts.

## 6. Operating

| Task | Command |
|---|---|
| Status / logs | `$C ps`, `$C logs -f api` |
| Deploy a new build | set `IMAGE_TAG=sha-<new>` in `.env`, then `$C pull && $C up -d` (migrations run first via `migrate`) |
| Roll back the code | set the previous `IMAGE_TAG`, `$C up -d` (migrations are not reverted automatically) |
| Promote / roll back a model | SSH tunnel to MLflow, `python -m scripts.promote_model --version N`, then `$C restart api` |
| Admin UIs | `ssh -L 3030:127.0.0.1:3030 -L 5050:127.0.0.1:5050 -L 9090:127.0.0.1:9090 user@server` *(not verified here)* |
| Rotate `API_KEY` | edit `.env`, `$C up -d proxy` |
| Change the dashboard password | new hash into `APP_BASIC_AUTH_HASH`, `$C up -d proxy` |
| Dashboard logs / health | `$C logs -f frontend`; `$C ps frontend` (healthcheck: `GET /healthz`) |
| Stop without data loss | `$C stop` or `$C down` (never `-v`) |

Logs are rotated by Docker (`json-file`, 3 × 10 MB per container); the API additionally
writes JSON logs to the `api-logs` volume (5 × 10 MB).

## 7. Backup and recovery

What to back up: the `fraud_detection` and `mlflow` databases, the `mlflow-artifacts`
volume (model files), and optionally `monitoring-data` (drift reports; rebuildable) and
`grafana-data` (only if dashboards were edited in the UI; the provisioned one is in Git).

**Backup** (verified on the development stack; read-only for the database):

```bash
mkdir -p backups/$(date -u +%Y%m%dT%H%M%SZ) && B=$_
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/fraud_detection.dump && pg_dump -U "$POSTGRES_USER" -d mlflow -Fc -f /tmp/mlflow.dump'
docker compose cp db:/tmp/fraud_detection.dump $B/
docker compose cp db:/tmp/mlflow.dump $B/
docker compose exec -T db rm /tmp/fraud_detection.dump /tmp/mlflow.dump
docker run --rm -v fraud-detection-system_mlflow-artifacts:/data:ro -v "$PWD/$B:/backup" \
  postgres:16-alpine tar czf /backup/mlflow-artifacts.tgz -C /data .
```

(Git Bash on Windows: prefix `docker compose exec` lines with `MSYS_NO_PATHCONV=1` and use
`$(pwd -W)` instead of `$PWD`. Avoid PowerShell `>` redirection for dumps: it re-encodes
binary output.) Copy `backups/` off the server (object storage, another host). Schedule the
block with cron/systemd timer, e.g. daily, keeping 14 days *(scheduling not verified here)*.

**Restore** (verified by restoring the dumps into a separate, throwaway PostgreSQL server:
row counts, Alembic revision, runs, model version and `champion` alias all matched; the
artifact archive's model checksum matched):

```bash
# into an EMPTY database on the target server (stop the api and mlflow first)
docker compose stop api mlflow
docker compose cp $B/fraud_detection.dump db:/tmp/
docker compose exec db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error /tmp/fraud_detection.dump'
docker compose cp $B/mlflow.dump db:/tmp/
docker compose exec db sh -c 'pg_restore -U "$POSTGRES_USER" -d mlflow --no-owner --role=mlflow --exit-on-error /tmp/mlflow.dump'
docker run --rm -v fraud-detection-system_mlflow-artifacts:/data -v "$PWD/$B:/backup:ro" \
  postgres:16-alpine sh -c 'tar xzf /backup/mlflow-artifacts.tgz -C /data && chown -R 10002:10002 /data'
docker compose up -d
```

Restoring over existing data: never restore into a non-empty database. Restore into a new
database, verify it, then switch over. After any unclean shutdown check
`docker compose logs db` for "database system is ready to accept connections" and no
`ERROR`/`PANIC` lines before resuming writes.

## 8. Security checklist

- [ ] `.env` mode 600, not in Git; unique random values for every password and `API_KEY`.
- [ ] Firewall: only 22 (restricted), 80, 443 open. `docker compose … config` shows no
      ports for `db` and `api`; MLflow/Prometheus/Grafana on `127.0.0.1` only.
- [ ] `PROXY_BIND=0.0.0.0` set only on the public server.
- [ ] Grafana admin password changed from any default; anonymous access off (default here).
- [ ] Backups copied off the server and a restore tested.
- [ ] Docker data disk usage monitored/alerted (a full disk stops PostgreSQL).
- [ ] The shared API key is adequate only for a single trusted client; add per-client auth
      (OAuth2/JWT or an API gateway) before opening the API to several consumers.
- [ ] Dashboard: strong unique basic-auth password; `APP_DOMAIN` ≠ `API_DOMAIN`;
      `docker compose … config` shows no ports for `frontend`.
- [ ] Optionally restrict `APP_DOMAIN` to office/VPN IPs (Caddy `remote_ip` matcher or the
      cloud firewall): basic auth is the dashboard's only gate.

## 9. Known limitations

- Single host: no high availability. PostgreSQL and the artifacts live on that host.
- No deploy workflow: CI builds and publishes images; rolling them out is a manual
  `pull && up -d` on the server.
- MLflow has no authentication; it must stay on the private network / SSH tunnel.
- Prometheus metrics are per API process; scale with containers, not workers.
- The Let's Encrypt path of the Caddyfile is standard Caddy behaviour but was not exercised
  here (no public domain).
- Dashboard access is one shared basic-auth account: no per-user identities, roles,
  lockout after failed attempts or audit trail of who changed an alert. Add an identity
  provider (OIDC via an auth proxy such as oauth2-proxy) before giving several analysts access.
- The CSP allows `'unsafe-inline'` scripts and styles (needed by the Next.js App Router
  bootstrap and chart styles without nonces).
- Container image CVEs change over time: rebuild regularly so base-image fixes are picked
  up, and scan the images (e.g. Trivy) in your registry.
