# Real-Time Credit Card Fraud Detection System

An end-to-end machine learning system that scores credit card transactions in real time.
It covers training, imbalance-aware evaluation, explainability, an MLflow model registry, a
FastAPI scoring service that stores every prediction in PostgreSQL, fraud-alert management,
Prometheus/Grafana monitoring, data/prediction drift detection, the **FraudGuard** web
dashboard (Next.js), Docker images and CI.

> **Deployment status:** the full production stack (API, MLflow, PostgreSQL, dashboard,
> Caddy HTTPS proxy, monitoring) is **verified locally** in a disposable Docker stack. It has
> **not** been deployed to a cloud server; see [docs/deployment.md](docs/deployment.md).

**Champion model:** Balanced Random Forest, registered as `fraud-detection-random-forest`
version 1 behind the MLflow alias `champion`, decision threshold **0.345**.

Held-out test results (`artifacts/final_test_results.json`, offline evaluation, not live traffic):

| Precision | Recall | F1 | ROC-AUC | PR-AUC |
|---|---|---|---|---|
| 0.929 | 0.750 | 0.830 | 0.937 | 0.774 |

---

## Contents

1. [Architecture](#architecture)
2. [Tech stack](#tech-stack)
3. [Repository layout](#repository-layout)
4. [Local development (Python on the host)](#local-development-python-on-the-host)
5. [Docker stack](#docker-stack)
6. [Environment variables](#environment-variables)
7. [Database migrations](#database-migrations)
8. [MLflow registry and model loading](#mlflow-registry-and-model-loading)
9. [API](#api)
10. [Monitoring](#monitoring)
11. [Testing](#testing)
12. [CI/CD](#cicd)
13. [Production deployment](#production-deployment)
    - [Frontend (FraudGuard)](#frontend-fraudguard)
14. [Backup and recovery](#backup-and-recovery)
15. [Troubleshooting](#troubleshooting)
16. [Security](#security)

---

## Architecture

```text
                         Docker network "fraud-net" (internal service names)
  ┌────────────────────────────────────────────────────────────────────────────────┐
  │                                                                                │
  │  browser ─HTTPS─▶ proxy (Caddy, prod) ─▶ frontend:3000 (Next.js, basic auth)    │
  │                    APP_DOMAIN                     │ /api/backend (server side) │
  │                                                   ▼                            │
  │  client ──HTTPS──▶ proxy (Caddy, prod only) ──▶ api:8000 (FastAPI, 1 worker)   │
  │                    API_DOMAIN, /metrics blocked,│  loads models:/…@champion    │
  │                    X-API-Key required           │  at startup                  │
  │                                                 ├──────────▶ mlflow:5000       │
  │                                                 │            registry + model  │
  │                                                 │            artifacts         │
  │                                                 ▼                 │            │
  │                       db:5432 (PostgreSQL 16) ◀───────────────────┘            │
  │                         ├─ fraud_detection  (transactions, predictions,        │
  │                         │                    fraud_alerts, prediction_labels)  │
  │                         └─ mlflow           (runs, registered models, aliases) │
  │                                                                                │
  │  prometheus:9090 ── scrapes api:8000/metrics ──▶ grafana:3000 (dashboards)     │
  │  migrate (one-shot): alembic upgrade head                                      │
  └────────────────────────────────────────────────────────────────────────────────┘

  Volumes: pgdata · mlflow-artifacts · monitoring-data · api-logs · prometheus-data
           · grafana-data (· caddy-data, caddy-config in production)
  Read-only bind mounts into the API: ./data/raw (drift reference) · ./artifacts
```

The offline training pipeline (`scripts/train_pipeline.py`) and the design principles are
described in [docs/architecture.md](docs/architecture.md). Deployment details are in
[docs/deployment.md](docs/deployment.md).

## Tech stack

| Area | Tools |
|---|---|
| Runtime | Python 3.14.2 (the version the champion was serialised with; source stays 3.11-compatible) |
| Modelling | scikit-learn 1.9.1, imbalanced-learn, XGBoost, SHAP |
| Registry | MLflow 3.18.1 (PostgreSQL backend in Docker, SQLite locally), skops serialisation |
| Serving | FastAPI, Pydantic 2, Uvicorn |
| Storage | PostgreSQL 16, SQLAlchemy 2, Alembic |
| Monitoring | prometheus-client, Prometheus 3.4, Grafana 12, SciPy (KS + PSI drift) |
| Delivery | Docker (multi-stage, non-root), Docker Compose, Caddy (TLS), GitHub Actions, GHCR |
| Frontend | Next.js 16 (App Router, standalone), TypeScript, TanStack Query, Recharts, Zod |
| Testing | pytest, httpx, Vitest + Testing Library |

## Repository layout

```text
src/
  api/          FastAPI app (main.py), routes, monitoring routes, schemas, prediction service
  config/       MLflow and monitoring settings (environment-driven)
  database/     SQLAlchemy models, connection, repository
  monitoring/   logging, Prometheus metrics, middleware, drift detection, reports
  data/ features/ preprocessing/ models/ evaluation/   training pipeline modules
scripts/
  train_pipeline.py            offline training (does not run automatically)
  run_drift_monitoring.py      drift run / reference dataset build
  migrate_mlflow_registry.py   copy the local MLflow store to the PostgreSQL-backed server
  promote_model.py             move the champion alias (promotion / rollback)
alembic/                       database migrations
docker/                        MLflow image, PostgreSQL init script, Caddyfile
monitoring/                    Prometheus configs, Grafana provisioning and dashboard
tests/                         unit/API tests, fixtures, integration/ (containerised)
frontend/                      FraudGuard dashboard (Next.js), its Dockerfile and README
requirements/                  prod.in (top-level pins), prod.txt (lock), ci.txt
Dockerfile                     API image
docker-compose.yml             full stack, localhost-only ports (development defaults)
docker-compose.prod.yml        production override (no direct ports, HTTPS proxy)
.github/workflows/             ci.yml, docker-build.yml
```

## Local development (Python on the host)

Windows PowerShell shown; on macOS/Linux use `source venv/bin/activate`.

```powershell
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt          # full dev/training environment
copy .env.example .env                   # then replace every change_me value
```

Place the Kaggle *Credit Card Fraud Detection* dataset at `data/raw/creditcard.csv`.

Start only PostgreSQL in Docker, apply migrations, then run the API on the host:

```powershell
docker compose up -d db
alembic upgrade head
uvicorn src.api.main:app --reload --port 8000
```

Locally the API loads the champion from the SQLite store `mlflow.db` + `mlruns/` (no
`MLFLOW_TRACKING_URI` set). To use the Docker MLflow server instead set
`MLFLOW_TRACKING_URI=http://127.0.0.1:5050`.

Host ports used by this project (other local applications occupy 3000/3001/5000/8000-8001):
PostgreSQL **5433**, API (Docker) **8080**, MLflow **5050**, Prometheus **9090**, Grafana **3030**.

## Docker stack

```powershell
docker compose up -d --build     # db, migrate, mlflow, api, prometheus, grafana
docker compose ps                # all services "healthy"; migrate "Exited (0)"
docker compose logs -f api
docker compose restart api       # e.g. after promoting a new champion
docker compose stop              # stop containers, keep everything
docker compose start
docker compose down              # remove containers + network, KEEP volumes
```

> **Never run `docker compose down -v`** (or `docker volume rm`/`prune` on this project):
> it deletes the database, the model registry, model artifacts and monitoring history.

The Compose project name is pinned (`name: fraud-detection-system`), so volumes are always
`fraud-detection-system_<name>`. All published ports bind to `127.0.0.1` only.

| Service | URL | Notes |
|---|---|---|
| API | http://127.0.0.1:8080/docs | Swagger UI |
| MLflow | http://127.0.0.1:5050 | registry UI; not for public exposure |
| Prometheus | http://127.0.0.1:9090/targets | `api:8000` should be `up` |
| Grafana | http://127.0.0.1:3030 | login with `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD` |
| PostgreSQL | 127.0.0.1:5433 | from containers: `db:5432` |

**First start on a new machine** (fresh volumes): the MLflow registry is empty until it is
migrated, see [MLflow registry](#mlflow-registry-and-model-loading). The PostgreSQL init
script creates the `mlflow` database and role automatically on a fresh volume; on an existing
volume run it once:

```bash
MSYS_NO_PATHCONV=1 docker compose exec db sh /docker-entrypoint-initdb.d/10-mlflow-database.sh
```

(`MSYS_NO_PATHCONV=1` is only needed in Git Bash on Windows, which otherwise rewrites
container paths.)

## Environment variables

All configuration is environment-driven. [.env.example](.env.example) lists every variable
the code or Compose reads, with defaults; anything else is ignored. Key ones:

| Variable | Used by | Purpose |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | compose | application database |
| `DATABASE_URL` | host Python | `…@localhost:5433/…`; containers build their own `db:5432` URL |
| `MLFLOW_DB_USER`, `MLFLOW_DB_PASSWORD` | compose, migration script | MLflow registry database role |
| `MLFLOW_TRACKING_URI` | API, scripts | unset → local `mlflow.db`; Docker API uses `http://mlflow:5000` |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | compose | Grafana login (required) |
| `DB_HOST_PORT`, `API_HOST_PORT`, `MLFLOW_HOST_PORT`, `PROMETHEUS_HOST_PORT`, `GRAFANA_PORT` | compose | localhost ports |
| `LOG_LEVEL`, `LOG_FORMAT`, `LOGS_DIR` | API | structured logging |
| `CORS_ALLOWED_ORIGINS` | API | comma-separated origins; CORS disabled when empty |
| `RAW_DATA_PATH`, `HOLDOUT_RESULTS_PATH`, `MONITORING_REPORT_DIR`, `DRIFT_*`, `PREDICTION_*` | API | monitoring settings |
| `API_IMAGE`, `MLFLOW_IMAGE`, `FRONTEND_IMAGE`, `IMAGE_TAG`, `API_DOMAIN`, `API_KEY`, `PROXY_*` | prod compose | production only |
| `APP_DOMAIN`, `APP_BASIC_AUTH_USER`, `APP_BASIC_AUTH_HASH` | prod compose (Caddy) | dashboard hostname and login (bcrypt hash, single-quoted in `.env`) |
| `BACKEND_API_URL`, `BACKEND_API_KEY`, `NEXT_PUBLIC_API_BASE_URL` | frontend | see [frontend/README.md](frontend/README.md); the key is server-side only |

The API container receives only the variables it needs (no `env_file`), so other secrets
such as the Grafana password never reach it. Compose refuses to start when a required secret
is missing.

## Database migrations

```powershell
alembic upgrade head      # host (uses DATABASE_URL)
alembic current
alembic check             # fails if the models and migrations disagree
```

In Docker the one-shot `migrate` service runs `alembic upgrade head` before the API starts.
CI applies all migrations to an empty database, runs `alembic check` and a full
downgrade/upgrade round trip.

## MLflow registry and model loading

The API loads `models:/fraud-detection-random-forest@champion` once at startup, using
`MLFLOW_TRACKING_URI`. The threshold (0.345) is fixed in `src/api/service.py`; changing the
champion never changes it.

- **Local:** SQLite `mlflow.db` with artifacts in `mlruns/`.
- **Docker:** the `mlflow` server stores metadata in the PostgreSQL database `mlflow` and
  serves artifacts from the `mlflow-artifacts` volume (`mlflow-artifacts:/` URIs), so every
  client resolves the model the same way. It is reachable only inside the network and on
  `127.0.0.1:5050`.

**Moving the local registry into the Docker registry** (one-off, keeps run ids, version
numbers and aliases; the source is opened read-only, back it up first):

```bash
python -m scripts.migrate_mlflow_registry --dry-run
python -m scripts.migrate_mlflow_registry
MSYS_NO_PATHCONV=1 docker compose run --rm --no-deps --user root \
  -v "$(pwd -W)/mlruns:/src:ro" --entrypoint sh mlflow \
  -c 'cp -a /src/. /mlartifacts/ && chown -R mlflow:mlflow /mlartifacts && find /mlartifacts -type d -exec chmod 755 {} + && find /mlartifacts -type f -exec chmod 644 {} +'
python -m scripts.migrate_mlflow_registry --validate-only --tracking-uri http://127.0.0.1:5050
```

(`$(pwd -W)` is Git Bash on Windows; on Linux/macOS use `$PWD`.) The validation step checks the alias and compares the served model's predictions on 500 real
transactions with the local champion (they must be identical).

**Promoting a model / rollback** (after registering a new version with the training
pipeline):

```powershell
$env:MLFLOW_TRACKING_URI = "http://127.0.0.1:5050"
python -m scripts.promote_model --show
python -m scripts.promote_model --version 2 --dry-run
python -m scripts.promote_model --version 2        # asks you to type "promote"
docker compose restart api                          # load the new champion
python -m scripts.promote_model --version 1 --yes   # rollback
```

`/metrics` exposes `fraud_model_info{model_version=…}`, so Grafana shows which version serves.

## API

Interactive docs: `/docs` (Swagger) and `/openapi.json`. All routes are under `/api/v1`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | liveness + `model_loaded` |
| GET | `/model` | loaded model name, registry version, alias, threshold (read-only) |
| POST | `/predict` | score one transaction, persist it, open an alert if fraud |
| POST | `/predict/batch` | score up to N transactions atomically |
| GET | `/predictions`, `/predictions/{id}` | prediction history (filters, pagination) |
| GET | `/transactions`, `/transactions/{id}` | stored transactions |
| GET / PATCH | `/alerts`, `/alerts/{id}` | fraud alerts; status `OPEN → UNDER_REVIEW → RESOLVED` |
| GET | `/monitoring/health`, `/monitoring/metrics` | component health, metrics snapshot |
| GET | `/monitoring/predictions/summary?window=24h` | volumes, fraud rate, score distribution |
| GET / POST | `/monitoring/drift`, `/monitoring/drift/run`, `/monitoring/drift/history` | drift reports |
| GET | `/monitoring/performance?window=30d` | live metrics from ground-truth labels |
| PUT | `/monitoring/labels/{prediction_id}` | record the confirmed outcome |
| GET | `/metrics` (no prefix) | Prometheus exposition (internal) |

Example (PowerShell, development stack):

```powershell
Invoke-RestMethod http://127.0.0.1:8080/api/v1/health
```

Every response carries `X-Request-ID` and `X-Correlation-ID` headers; logs are JSON with the
same ids. Database errors are returned as generic messages (no SQL, hosts or values).

## Monitoring

- **Prometheus** scrapes `api:8000/metrics` (and, in development, an API running on the host
  at `host.docker.internal:8000`). Metrics: HTTP rate/latency/errors, predictions by
  decision, probability histogram, batch sizes, model info and threshold, database health
  and failures, drift status.
- **Grafana** provisions the Prometheus datasource and the dashboard
  *Fraud Detection - Operations & Model Monitoring* (15 panels). Anonymous access and
  sign-up are disabled.
- **Drift:** build the reference sample once, then trigger runs (reports are stored in the
  `monitoring-data` volume):

  ```powershell
  docker compose exec api python -m scripts.run_drift_monitoring --build-reference
  docker compose exec api python -m scripts.run_drift_monitoring
  ```

  Runs report `insufficient_data` until the window holds at least `DRIFT_MIN_SAMPLES` (100)
  transactions. A run can also be started with `POST /api/v1/monitoring/drift/run`.
- **Inference latency** in `/monitoring/predictions/summary` is per API process (it resets on
  restart). `sample_size` counts scored transactions and `request_count` the requests they
  came in; each batch row counts once, at its batch's per-row time. (Before Phase 10 a batch
  counted as one sample, which is why 252 scored transactions showed only five samples.)
- **Dashboard:** the FraudGuard *Monitoring & Drift* page shows the same data; Grafana remains
  the operations view.

## Testing

```powershell
pytest -q                                     # default: deterministic fixture model
$env:FRAUD_TEST_REAL_ARTIFACTS = "1"; pytest -q   # also the real champion + holdout file
```

- **Database:** every test runs in a transaction that is rolled back. With
  `TEST_DATABASE_URL` set (as in CI) tests use that database and migrate it to head first;
  otherwise they use `DATABASE_URL`, still without keeping any write.
- **Model:** by default a small seeded Random Forest is registered in a temporary MLflow
  registry and loaded through the same code path as production, so no developer files are
  required. `FRAUD_TEST_REAL_ARTIFACTS=1` uses your real registry and runs
  `tests/test_champion_model.py`; without it those tests are reported as skipped with that
  reason.
- **Frontend:** `cd frontend && npm run lint && npm run typecheck && npm test && npm run build`
  (Vitest with mocked services; no backend needed).
- **Containerised integration tests** (`tests/integration`) write data, so run them only
  against a disposable stack started with a separate project name and ports, never against
  the development stack:

  ```bash
  export CONTAINER_PREFIX=fraud-it DB_HOST_PORT=15433 MLFLOW_HOST_PORT=15050 \
         API_HOST_PORT=18080 PROMETHEUS_HOST_PORT=19090 GRAFANA_PORT=13030
  docker compose -p fraud-it up -d --wait db mlflow   # then migrate the registry into it (see above)
  docker compose -p fraud-it up -d --wait
  INTEGRATION_BASE_URL=http://127.0.0.1:18080 pytest tests/integration -v
  docker compose -p fraud-it up -d --force-recreate
  INTEGRATION_BASE_URL=http://127.0.0.1:18080 pytest tests/integration -k restart
  ```

  Behind the production proxy add `INTEGRATION_API_KEY`, `INTEGRATION_TLS_VERIFY=0` (local
  certificate) and `INTEGRATION_PROMETHEUS_URL`.

## CI/CD

| Workflow | Trigger | Does |
|---|---|---|
| `.github/workflows/ci.yml` | push to `main`, pull requests | ruff (syntax/undefined names on the whole repo, full rules on deployment code, full report non-blocking), Python 3.11 syntax check, migrations on an empty PostgreSQL service + `alembic check` + round trip, full test suite (fixture model), frontend lint/typecheck/tests/build + `npm audit` (production deps), Compose validation (dev + prod, no direct db/api/frontend ports in prod), Caddyfile validation, the three image builds, image hygiene checks |
| `.github/workflows/docker-build.yml` | push to `main`, `v*.*.*` tags, PRs | builds `fraud-detection-api`, `fraud-detection-mlflow` and `fraudguard-frontend`; on non-PR events pushes to `ghcr.io/<owner>/…` with `sha-<sha>`, `main`, and for releases `<version>`, `<major>.<minor>`, `latest` |

Secrets: none beyond the built-in `GITHUB_TOKEN` (`packages: write`). Set the repository
variable `PUBLISH_IMAGES=false` to disable publishing. There is no deploy workflow because no
deployment target is configured; see [docs/deployment.md](docs/deployment.md).

## Production deployment

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

The override removes the host ports of `db` and `api`, adds a Caddy reverse proxy with
automatic HTTPS that blocks `/metrics` and requires an `X-API-Key` header (except
`/api/v1/health`), runs pre-built images (`API_IMAGE`, `MLFLOW_IMAGE`, `IMAGE_TAG`), and uses
`restart: always`. MLflow, Prometheus and Grafana remain on `127.0.0.1` for SSH tunnels.
Full guide, including a recommended hosting option: [docs/deployment.md](docs/deployment.md).

### Frontend (FraudGuard)

The dashboard (overview, transactions, fraud alerts, prediction studio, model, monitoring &
drift) lives in [frontend/](frontend/README.md). Locally it runs with Node on port 3200
against the development API (`cd frontend && npm install && npm run dev`); it is not part
of the development Compose file. In production the `frontend` service runs internally and
Caddy serves it on `APP_DOMAIN` behind basic auth. Its server-side proxy calls `api:8000`
on the private network, so no API key reaches the browser.

What is verified locally vs. not:

| Verified locally (disposable stack) | Not verified (needs a real server) |
|---|---|
| Image builds, non-root, read-only rootfs, healthchecks | Let's Encrypt certificates for real domains |
| HTTPS routing for both hostnames, API key and basic auth, `/metrics` blocked, security headers | DNS, firewall, SSH tunnels on a VM |
| Browser end-to-end run of every page through the proxy | Backup scheduling, off-host copies |
| Backup/restore of the registry into a fresh database | Load, availability, multi-user access |

## Backup and recovery

```bash
docker compose exec db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/fraud_detection.dump && pg_dump -U "$POSTGRES_USER" -d mlflow -Fc -f /tmp/mlflow.dump'
docker compose cp db:/tmp/fraud_detection.dump backups/
docker compose cp db:/tmp/mlflow.dump backups/
docker compose exec db rm /tmp/fraud_detection.dump /tmp/mlflow.dump
```

Plus the model artifacts volume, and the restore procedure: see
[docs/deployment.md#backup-and-recovery](docs/deployment.md#backup-and-recovery).
`backups/` is gitignored.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `fraud-mlflow` "unhealthy" on a small machine | MLflow imports slowly (1-4 min). The healthcheck grace period is 300 s; check `docker compose logs mlflow` for "Application startup complete". |
| MLflow container exceeds memory | Its GenAI job runner is disabled (`MLFLOW_SERVER_ENABLE_JOB_EXECUTION=false`); keep it disabled. |
| API `model_loaded: false` / restarting | Registry empty or unreachable: check `python -m scripts.promote_model --show` with `MLFLOW_TRACKING_URI=http://127.0.0.1:5050`; migrate the registry. |
| `RESOURCE_DOES_NOT_EXIST` / artifact errors | Artifacts not copied into the `mlflow-artifacts` volume, or wrong permissions; rerun the copy step. |
| `input/output error` from Docker, PostgreSQL `could not open file` | The disk holding Docker's data is full. Free space, restart Docker Desktop, then check `docker compose logs db` for a clean recovery before continuing. |
| Git Bash: `C:/Program Files/Git/...: No such file` | Prefix the command with `MSYS_NO_PATHCONV=1`. |
| Drift status `insufficient_data` | Fewer than 100 transactions in the window, or no reference: run `--build-reference`. |
| Port already in use | Change `API_HOST_PORT`, `MLFLOW_HOST_PORT`, … in `.env`. |
| `OpenBLAS ... Memory allocation failed` on the host | Low RAM; set `OPENBLAS_NUM_THREADS=1`. |

## Security

- `.env` is gitignored and excluded from the Docker build context (`.dockerignore` whitelists
  only source, migrations, scripts and the lock file); images contain no data, models or
  secrets. `.env.example` holds placeholders only.
- Containers run as non-root users; the API code is read-only for its user.
- Development ports bind to `127.0.0.1`; in production PostgreSQL and the API have no host
  ports and only the proxy is reachable. MLflow has no authentication of its own and must
  never be exposed publicly.
- `/metrics` is blocked at the proxy and scraped over the internal network.
- Grafana: login required, anonymous access and sign-up disabled.
- The API itself has no user authentication; in production the proxy enforces a shared
  `X-API-Key`. For multi-tenant or internet-facing use, add per-client authentication.
- Logs redact sensitive keys (including raw transaction data) and credentials in URLs.
- Dashboard: no backend secret in the browser bundle or requests (`NEXT_PUBLIC_*` holds no
  secrets); the frontend proxy allows only `GET`/`POST`/`PATCH` on `/api/v1/*`; exported CSVs
  escape formula prefixes (`= + - @`). Production access is one shared basic-auth login at
  Caddy with CSP, HSTS and frame denial; there are no per-user accounts or audit trail.

## License

MIT
