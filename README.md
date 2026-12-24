# Real-Time Credit Card Fraud Detection System

An end-to-end machine learning system that scores credit card transactions in real time.
It covers training, imbalance-aware evaluation, explainability, an MLflow model registry, a
FastAPI scoring service that stores every prediction in PostgreSQL, fraud-alert management,
Prometheus/Grafana monitoring, data/prediction drift detection, the **FraudGuard** web
dashboard (Next.js) and CI.

> **Deployment status:** prepared for [Render](docs/deployment.md) (API and PostgreSQL) and
> Vercel (dashboard), and tested locally with the production start command. It has **not**
> been deployed yet.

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
4. [Local development](#local-development)
5. [Environment variables](#environment-variables)
6. [Database migrations](#database-migrations)
7. [MLflow registry and model loading](#mlflow-registry-and-model-loading)
8. [API](#api)
9. [Monitoring](#monitoring)
10. [Testing](#testing)
11. [CI/CD](#cicd)
12. [Production deployment](#production-deployment)
    - [Frontend (FraudGuard)](#frontend-fraudguard)
13. [Backup and recovery](#backup-and-recovery)
14. [Troubleshooting](#troubleshooting)
15. [Security](#security)

---

## Architecture

```text
 browser ─HTTPS─▶ dashboard (Next.js, Vercel)          sign-in, CSP + security headers
                    │  /api/backend/* (server side, adds X-API-Key)
                    ▼
 client ─HTTPS─▶ API (FastAPI, Render)                 X-API-Key required except health
                    │  serves model_bundle/ (champion v1, threshold 0.345), no MLflow
                    ▼
                  PostgreSQL (Render)                  transactions, predictions,
                                                       fraud_alerts, prediction_labels
```

Locally the same parts run directly on your machine: `uvicorn`, `npm run dev` and an installed
PostgreSQL. There the API loads the champion from the local MLflow registry (`mlflow.db` +
`mlruns/`) unless `MODEL_SOURCE=bundled`. Prometheus and Grafana are optional.

The offline training pipeline (`scripts/train_pipeline.py`) and the design principles are
described in [docs/architecture.md](docs/architecture.md). Deployment details are in
[docs/deployment.md](docs/deployment.md).

## Tech stack

| Area | Tools |
|---|---|
| Runtime | Python 3.14.2 (the version the champion was serialised with; source stays 3.11-compatible) |
| Modelling | scikit-learn 1.9.1, imbalanced-learn, XGBoost, SHAP |
| Registry | MLflow 3.18.1 (SQLite, local only), skops serialisation |
| Serving | FastAPI, Pydantic 2, Uvicorn |
| Storage | PostgreSQL 16, SQLAlchemy 2, Alembic |
| Monitoring | prometheus-client, optional Prometheus and Grafana, SciPy (KS + PSI drift) |
| Delivery | GitHub Actions, Render (native Python, `render.yaml`), Vercel |
| Frontend | Next.js 16 (App Router), TypeScript, TanStack Query, Recharts, Zod |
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
  start_api.sh                 production start command: migrations, then the API
  migrate_mlflow_registry.py   copy the local MLflow store to a PostgreSQL-backed server
  promote_model.py             move the champion alias (promotion / rollback)
alembic/                       database migrations
model_bundle/                  checksummed copy of champion version 1, served in production
monitoring/                    Prometheus config, Grafana provisioning and dashboard
tests/                         unit/API tests, fixtures, integration/ (against a running API)
frontend/                      FraudGuard dashboard (Next.js) and its README
requirements/                  prod.in (top-level pins), prod.txt (lock), ci.txt
render.yaml                    Render Blueprint: API service and PostgreSQL database
.github/workflows/             ci.yml
```

## Local development

Windows PowerShell shown; on macOS/Linux use `source venv/bin/activate`.

```powershell
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt          # full dev/training environment
copy .env.example .env                   # then replace every change_me value
```

Place the Kaggle *Credit Card Fraud Detection* dataset at `data/raw/creditcard.csv`.

Install [PostgreSQL](https://www.postgresql.org/download/) 16 or newer and create the role and
database once (use the password from your `.env`):

```powershell
psql -U postgres -c "CREATE ROLE fraud_user LOGIN PASSWORD '<password>'" -c "CREATE DATABASE fraud_detection OWNER fraud_user"
```

Apply the migrations and start the API, then the dashboard in a second terminal:

```powershell
alembic upgrade head
uvicorn src.api.main:app --reload --port 8080      # http://127.0.0.1:8080/docs

cd frontend
npm install                                        # first time; also see frontend/README.md
npm run dev                                        # http://localhost:3200
```

The API loads the champion from `mlflow.db` + `mlruns/`. On a machine without that registry,
set `MODEL_SOURCE=bundled` to use the copy in `model_bundle/`.

## Environment variables

All configuration is environment-driven. [.env.example](.env.example) lists every variable
the Python code reads, with defaults. Key ones:

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | API, scripts, tests, Alembic | PostgreSQL connection; `postgresql://` and `postgres://` also work |
| `MODEL_SOURCE` | API | `mlflow` (default) or `bundled` (default of `scripts/start_api.sh`) |
| `MLFLOW_TRACKING_URI` | API, scripts | unset → local `mlflow.db`; ignored with `MODEL_SOURCE=bundled` |
| `API_KEY`, `API_AUTH_REQUIRED` | API | require `X-API-Key` except on health checks; refuse to start without a key |
| `PORT` | `scripts/start_api.sh` | listening port, default 8000; set by Render |
| `LOG_LEVEL`, `LOG_FORMAT`, `LOGS_DIR` | API | structured logging |
| `CORS_ALLOWED_ORIGINS` | API | comma-separated origins; CORS disabled when empty |
| `RAW_DATA_PATH`, `HOLDOUT_RESULTS_PATH`, `MONITORING_REPORT_DIR`, `DRIFT_*`, `PREDICTION_*` | API | monitoring settings |
| `DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD_HASH`, `DASHBOARD_SESSION_SECRET` | frontend | dashboard sign-in (required); generate with `npm run hash-password` in `frontend/` |
| `BACKEND_API_URL`, `BACKEND_API_KEY`, `NEXT_PUBLIC_API_BASE_URL` | frontend | see [frontend/README.md](frontend/README.md); the key is server-side only |

## Database migrations

```powershell
alembic upgrade head      # uses DATABASE_URL
alembic current
alembic check             # fails if the models and migrations disagree
```

In production `scripts/start_api.sh` runs `alembic upgrade head` before the API starts.
CI applies all migrations to an empty database, runs `alembic check` and a full
downgrade/upgrade round trip.

## MLflow registry and model loading

The API loads `models:/fraud-detection-random-forest@champion` once at startup, using
`MLFLOW_TRACKING_URI`. The threshold (0.345) is fixed in `src/api/service.py`; changing the
champion never changes it.

- **Production (`MODEL_SOURCE=bundled`):** the API serves `model_bundle/`, an exact,
  checksummed copy of version 1, and does not use MLflow. Promoting another version in MLflow
  does not change the bundle.
- **Local (`MODEL_SOURCE=mlflow`, the default):** SQLite `mlflow.db` with artifacts in
  `mlruns/`. Browse it with `mlflow ui --backend-store-uri sqlite:///mlflow.db --port 5050`.

**Promoting a model / rollback** (local registry, after registering a new version with the
training pipeline):

```powershell
python -m scripts.promote_model --show
python -m scripts.promote_model --version 2 --dry-run
python -m scripts.promote_model --version 2         # asks you to type "promote"; then restart the API
python -m scripts.promote_model --version 1 --yes   # rollback
```

`scripts/migrate_mlflow_registry.py` can copy the local registry to a PostgreSQL-backed MLflow
server, if you ever run one; its docstring explains how.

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

Example (PowerShell, local API):

```powershell
Invoke-RestMethod http://127.0.0.1:8080/api/v1/health
```

Every response carries `X-Request-ID` and `X-Correlation-ID` headers; logs are JSON with the
same ids. Database errors are returned as generic messages (no SQL, hosts or values).

## Monitoring

- **Prometheus** (optional) scrapes `/metrics` of the local API on port 8080:
  `prometheus --config.file=monitoring/prometheus/prometheus.yml`. Metrics: HTTP
  rate/latency/errors, predictions by decision, probability histogram, batch sizes, model info
  and threshold, database health and failures, drift status.
- **Grafana** (optional): add a Prometheus datasource for `http://localhost:9090` with the UID
  `prometheus`, then import `monitoring/grafana/dashboards/fraud_detection_dashboard.json`
  (15 panels). On Linux you can use the files in `monitoring/grafana/provisioning/` instead.
- **Drift:** build the reference sample once (needs `data/raw/creditcard.csv`), then trigger
  runs. Reports are stored in `MONITORING_REPORT_DIR` (default `artifacts/monitoring`):

  ```powershell
  python -m scripts.run_drift_monitoring --build-reference
  python -m scripts.run_drift_monitoring
  ```

  Runs report `insufficient_data` until the window holds at least `DRIFT_MIN_SAMPLES` (100)
  transactions. A run can also be started with `POST /api/v1/monitoring/drift/run`.
- **Inference latency** in `/monitoring/predictions/summary` is per API process (it resets on
  restart). `sample_size` counts scored transactions and `request_count` the requests they
  came in; each batch row counts once, at its batch's per-row time. (Before Phase 10 a batch
  counted as one sample, which is why 252 scored transactions showed only five samples.)
- **Dashboard:** the FraudGuard *Monitoring & Drift* page shows the same data; Grafana is an
  optional operations view.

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
- **Integration tests** (`tests/integration`) write data, so run them only against an API on
  a disposable database, never the development or production one:

  ```powershell
  # terminal 1: an API on a throwaway database
  createdb -U postgres -O fraud_user fraud_it
  $env:DATABASE_URL = "postgresql://fraud_user:<password>@localhost:5432/fraud_it"
  alembic upgrade head
  uvicorn src.api.main:app --port 18080

  # terminal 2
  $env:INTEGRATION_BASE_URL = "http://127.0.0.1:18080"
  pytest tests/integration -v
  # restart the API in terminal 1, then check that the data survived
  pytest tests/integration -k restart
  ```

  If the API has `API_KEY` set, pass it as `INTEGRATION_API_KEY`.

## CI/CD

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests:

| Job | Does |
|---|---|
| Lint & static checks | ruff (syntax/undefined names on the whole repo, full rules on deployment code, full report non-blocking), start script syntax, Python 3.11 syntax check |
| Tests & migrations | migrations on an empty PostgreSQL + `alembic check` + round trip, full test suite (fixture model) |
| Frontend | lint, typecheck, tests, build, `npm audit` (production deps), no server settings in browser code, production server smoke test |
| Production start | installs only `requirements/prod.txt` and runs `scripts/start_api.sh` as Render does: refuses to start without a key, migrates, serves version 1 at 0.345, peak memory under 480 MB |

CI needs no secrets. Render deploys `main` after these checks pass (`autoDeployTrigger:
checksPass`); Vercel deploys on its own Git integration.

## Production deployment

| Part | Where | Configuration |
|---|---|---|
| API | Render web service, native Python | [render.yaml](render.yaml), `scripts/start_api.sh` |
| Database | Render PostgreSQL | [render.yaml](render.yaml); migrated on every API start |
| Dashboard | Vercel, root directory `frontend` | five environment variables |

Step-by-step guide, limits and security checklist: [docs/deployment.md](docs/deployment.md).

### Frontend (FraudGuard)

The dashboard (overview, transactions, fraud alerts, prediction studio, model, monitoring &
drift) lives in [frontend/](frontend/README.md). Its server-side proxy calls the API and adds
the API key, so the key never reaches the browser.

## Backup and recovery

With the PostgreSQL client tools (your `DATABASE_URL` without `+psycopg2`):

```powershell
pg_dump -Fc -f backups/fraud_detection.dump "postgresql://fraud_user:<password>@localhost:5432/fraud_detection"
pg_restore --no-owner --exit-on-error -d "<URL of an EMPTY database>" backups/fraud_detection.dump
```

Also copy `mlflow.db` and `mlruns/` together (the local model registry). `backups/` is
gitignored. For the hosted database see
[docs/deployment.md](docs/deployment.md#backup-and-recovery).

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `connection refused` from Alembic or the API | PostgreSQL is not running, or the host/port in `DATABASE_URL` is wrong. |
| API stops with `API_KEY must be set` | `API_AUTH_REQUIRED` is on (default of `scripts/start_api.sh`): set `API_KEY`. |
| API cannot load the champion locally | `mlflow.db` or `mlruns/` is missing: set `MODEL_SOURCE=bundled`, or check `python -m scripts.promote_model --show`. |
| `Bundled model does not match the checksum` | `model_bundle/model.skops` was altered (for example by line-ending conversion): restore it from Git. |
| PostgreSQL `could not open file` / `No space left` | The disk is full. Free space and check the PostgreSQL log before continuing. |
| Drift status `insufficient_data` | Fewer than 100 transactions in the window, or no reference: run `--build-reference`. |
| Port already in use | Start uvicorn with another `--port` and update `BACKEND_API_URL` in `frontend/.env.local`. |
| `OpenBLAS ... Memory allocation failed` | Low RAM; set `OPENBLAS_NUM_THREADS=1`. |
| Dashboard says sign-in is not configured | Set the three `DASHBOARD_*` variables; see [frontend/README.md](frontend/README.md#sign-in). |

## Security

- `.env` and `frontend/.env.local` are gitignored; the `.env.example` files hold placeholders only.
  In production, secrets live in Render's and Vercel's environment settings.
- With `API_KEY` set, the API requires `X-API-Key` on everything except `/api/v1/health` and
  `/api/v1/monitoring/health`, including `/metrics` and `/docs`. The production start script
  refuses to start without it. One shared key suits a single trusted client; add per-client
  authentication before opening the API to several.
- The Render database accepts connections only from inside Render.
- MLflow has no authentication of its own and must never be exposed publicly.
- Logs redact sensitive keys (including raw transaction data) and credentials in URLs.
- Dashboard: no backend secret in the browser bundle or requests (`NEXT_PUBLIC_*` holds no
  secrets); the frontend proxy allows only `GET`/`POST`/`PATCH` on `/api/v1/*`; exported CSVs
  escape formula prefixes (`= + - @`). All pages and API calls need its
  sign-in ([details](frontend/README.md#sign-in)); Next.js sends CSP, HSTS and frame denial
  (`frontend/next.config.ts`). There are no per-user accounts or audit trail.

## License

MIT
