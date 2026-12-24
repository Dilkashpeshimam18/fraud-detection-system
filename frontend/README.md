# FraudGuard — Fraud Detection & Intelligence Platform (frontend)

Web console for the Real-Time Fraud Detection API (`src/api` in the repository root).
Next.js App Router, TypeScript (strict), CSS Modules + CSS variables, TanStack Query,
Axios, React Hook Form + Zod, Recharts, Lucide icons and Sonner toasts.

It runs with Node and talks to any reachable fraud API. Production hosting is Vercel.

## Requirements

- Node.js 24 (`.nvmrc`). Tested with 24.13.0 / npm 11.6.2.
  `jsdom` is pinned to 29.x because jsdom 31 requires Node ≥ 24.15.
- A running fraud API, for example a local one on `http://127.0.0.1:8080`
  (`uvicorn src.api.main:app --reload --port 8080` in the repository root).

## Start

```bash
cd frontend
npm install
cp .env.example .env.local      # adjust if your API is elsewhere
npm run hash-password           # copy the two printed lines into .env.local
npm run dev                     # http://localhost:3200
```

Production build:

```bash
npm run build
npm start                       # http://localhost:3200
```

`NEXT_PUBLIC_*` values are inlined at **build** time; `BACKEND_API_URL` and
`BACKEND_API_KEY` are read at **request** time by the server.

## Configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | browser | Base URL for API calls (equivalent of `<api>/api/v1`). Default `/api/backend` (the built-in proxy). |
| `BACKEND_API_URL` | server only | Fraud API origin the proxy forwards to, e.g. `http://127.0.0.1:8080`. |
| `BACKEND_API_KEY` | server only | Sent as `X-API-Key`; needed when the API has `API_KEY` set, as on Render. |
| `DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD_HASH`, `DASHBOARD_SESSION_SECRET` | server only | Sign-in; see [Sign-in](#sign-in). Nobody can sign in until all three are valid. |
| `DASHBOARD_SESSION_MINUTES`, `DASHBOARD_CLIENT_IP_HEADER` | server only | Optional: session length (default 480) and the header with the visitor's address |

There is deliberately **no** `NEXT_PUBLIC_API_KEY`: anything prefixed `NEXT_PUBLIC_` is
compiled into the JavaScript bundle and visible to every visitor.

## Architecture

```
Browser ──(same origin)──> /api/backend/<path>  (Next.js route handler, server)
                               │  signed-in session required (401), same-origin writes (403)
                               │  allow-listed methods GET/POST/PATCH (others 405)
                               │  path segments [A-Za-z0-9_.-], no traversal
                               │  adds X-API-Key from BACKEND_API_KEY (if set)
                               │  upstream timeout 20 s (90 s for POST predict/batch)
                               │  -> 504, unreachable -> 502
                               ▼
                        BACKEND_API_URL/api/v1/<path>   (FastAPI)
```

Why a proxy: the API ships with CORS disabled (`CORS_ALLOWED_ORIGINS` empty, preflight
returns 405) and, in production, requires an API key. Forwarding
server-side needs no backend change and keeps the key out of the browser. Only
`/api/v1/*` is reachable; `/metrics`, `/docs` and other hosts are not. Cookies and
`Authorization` headers are never forwarded.

Direct mode (`NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8080/api/v1`) also works if
the API's `CORS_ALLOWED_ORIGINS` includes the frontend origin, without an API key.

```
src/
  app/                      routes; (dashboard)/ shares the AppShell layout
    api/backend/[...path]/  proxy route handler
  components/
    ui/                     design system (Button, Field, Card, Badge, Table, Skeleton,
                            EmptyState, ErrorState, ConfirmDialog, StatCard, Segmented)
    layout/                 AppShell, Sidebar, Header, ConnectionStatus, navigation
    dashboard/ transactions/ alerts/ prediction/ model/ monitoring/   page views
  hooks/                    TanStack Query hooks (queries + mutations with invalidation)
  lib/                      config, api-client (Axios), errors (ApiError), query-client,
                            query-keys, utils (formatters), validation/ (Zod), server/
  services/                 typed functions, one per backend endpoint
  types/                    TypeScript mirrors of the Pydantic schemas
```

- Every service error is normalised to `ApiError` (`network` / `timeout` / `http` /
  `cancelled` / `unknown`), with FastAPI `detail` strings and 422 field errors parsed.
- Queries retry transient failures (network, timeout, 502–504) at most twice and never
  retry 4xx; mutations are never retried automatically.
- The header status polls `GET /health` (every 30 s, or 10 s while disconnected). It shows
  **Connected** only after a real 2xx `healthy` response with the model loaded.
- Datetimes come from the API in UTC and are displayed in UTC.

## Sign-in

One shared account, configured by server-side variables. `npm run hash-password` asks for a
password (12+ characters, typed hidden) and prints its scrypt hash and a new session secret.

- **Everything is private by default.** `src/proxy.ts` requires a session for every path except
  `/login`, `/healthz`, `/api/auth/*` and build assets. The dashboard layout and the
  `/api/backend` route, which holds the API key, check it again.
- **Session:** an HMAC-signed token in an `HttpOnly`, `SameSite=Lax` cookie (in production also
  `Secure` with the `__Host-` prefix, so it needs HTTPS or localhost). It expires after a fixed
  time. Signing out revokes it; changing the username, password or secret ends all sessions.
- **When a session ends** while a page is open, a banner asks to sign in again instead of
  discarding what is on screen.
- **CSRF:** sign-in, sign-out and all API writes require an `Origin` equal to the dashboard's host.
- **Brute force:** 5 failed attempts per address and 100 in total per 15 minutes, then 429. If
  someone uses up the total, new sign-ins wait too; existing sessions keep working.
- Rate limits and sign-outs are kept in memory, **per server instance**. Vercel can run several
  and replaces them often, so the limits above can be exceeded there, and a stolen copy of a
  signed-out cookie may work until it expires. Use a long random password and add the firewall
  rule from the [deployment guide](../docs/deployment.md#3-dashboard-on-vercel).

## Overview dashboard

The overview keeps three data scopes apart, each labelled with a badge:

| Scope | Source | Shown |
| --- | --- | --- |
| **All time · database** | `total` of `GET /transactions?limit=5`, `GET /predictions?decision=FRAUD|LEGITIMATE&limit=1`, `GET /alerts?status=OPEN&limit=1` | Total transactions, fraud / legitimate predictions, fraud detection rate (fraud ÷ scored predictions), open alerts |
| **Last N · predictions** (24h / 7d / 30d / 90d) | `GET /monitoring/predictions/summary`, `GET /monitoring/performance` | Window KPIs incl. average fraud probability, activity chart, fraud-vs-legitimate split, probability histogram with the decision threshold, label coverage and live/offline metrics |
| **Live · current process** | `GET /health`, `GET /monitoring/health`, `GET /monitoring/drift`, `GET /monitoring/metrics` | System health (Healthy / Degraded / Unavailable / Unknown), last drift report, in-process counters |

- Totals never download records in bulk: each count is one request returning at most 5 rows.
- "Fraud" always means *predicted* fraud. Precision/recall appear only when the backend
  reports enough ground-truth labels; held-out results are labelled *offline evaluation*.
- The activity chart uses the backend's UTC buckets. Buckets the backend omits (no
  predictions) are drawn as 0; nothing is interpolated or derived from totals.
- Chart colours (`#0EA5E9` legitimate, `#EA580C` predicted fraud) were validated for
  colour-vision deficiency on the dark surface; each chart has a legend and a data table.
- Overview queries refresh every 60 s while the tab is visible; queries with the same
  key (e.g. the open-alert count used by the header bell) are shared, not repeated.

## Workspaces (M4–M6)

| Page | What it does | Notes |
| --- | --- | --- |
| **Transactions** | Server-paginated table, decision filter, exact ID lookup, refresh, detail drawer (`?id=`) | The decision filter uses `GET /predictions?decision=` (predictions are 1:1 with transactions); nothing is filtered in the browser. Below 640 px rows render as labelled cards. |
| **Fraud Alerts** | Per-status and unreviewed counts, status + review filters, investigation drawer (`?id=`), review / resolve / reopen with confirmation and toasts | Actions are derived from `ALLOWED_ALERT_TRANSITIONS` (OPEN → UNDER_REVIEW \| RESOLVED, UNDER_REVIEW → OPEN \| RESOLVED, RESOLVED final); the API still validates and its 409 message is shown. Lists, counts, the header bell and the overview refresh after an update. |
| **Prediction Studio** | Single scoring (RHF + Zod mirroring `TransactionInput`), result with probability meter and threshold; CSV batch scoring; prediction history | Every submit is confirmed (scoring persists records). CSV: `.csv`, ≤ 5 MB, ≤ 5,000 rows, required headers in any order, row-level errors, preview, explicit opt-in to leave invalid rows unsent, chunks of 25 (API max 1,000; keeps each request well inside the proxy timeout), progress, results CSV (formula-escaped). A 4xx chunk is reported as rejected (nothing stored); a network/timeout/5xx chunk is marked *outcome unknown*, the run stops and that chunk is never resubmitted automatically — only never-sent rows can be submitted, by an explicit click. |
| **Model Intelligence** | Loaded model (`GET /model`), offline evaluation — held-out test set, ground-truth performance (7/30/90/365 d), models on stored predictions, explainability status | The held-out file has no confusion matrix, so none is shown (it cannot be derived from precision/recall). Live precision/recall/confusion matrix appear only when the API reports `status: available`. |
| **Monitoring & Drift** | Health (4 states), in-process counters, inference latency, window comparison (24 h / 7 d / 30 d), timeline + probability distribution, drift report with feature-level PSI/KS, drift history, run-drift action, ground-truth performance | Missing values show *Unavailable*, never 0. A started drift run is polled every 5 s (stops when the report exists or after 10 min); other monitoring queries refresh at most every 60 s. |

## Backend endpoints used

| Endpoint | Used by |
| --- | --- |
| `GET /health` | Connection status, system status, Model page fallback |
| `GET /model` *(added in Phase 10)* | Model Intelligence: loaded model name, registry version, alias, threshold |
| `GET /transactions`, `GET /transactions/{id}` | Transactions table, detail drawer and ID search; overview |
| `GET /predictions`, `GET /predictions/{id}` | Decision filter, prediction history, related alert in the transaction drawer, model version of a new prediction; overview totals |
| `POST /predict`, `POST /predict/batch` | Prediction Studio |
| `GET /alerts`, `GET /alerts/{id}`, `PATCH /alerts/{id}` | Alert center (counts use `total` with `limit=1`), header bell, overview |
| `GET /monitoring/health`, `GET /monitoring/metrics` | System status, live counters |
| `GET /monitoring/predictions/summary` | Overview, window comparison, charts, latency, models on predictions |
| `GET /monitoring/performance` | Offline evaluation and ground-truth performance |
| `GET /monitoring/drift[?run_id=]`, `GET /monitoring/drift/history`, `POST /monitoring/drift/run` | Drift monitoring |

### `GET /api/v1/model` (backend extension)

Read-only metadata of the model the API loaded at startup (no registry call per request,
no promotion or other administration). Implemented in `src/api/routes.py`, schema
`ModelInfo` in `src/api/schemas.py`, tests in `tests/test_model_info_api.py`. With
`API_KEY` set it requires `X-API-Key` like every route except the health checks.

```json
{
  "model_loaded": true,
  "model_name": "fraud-detection-random-forest",
  "model_version": "1",
  "model_alias": "champion",
  "version_resolved": true,
  "threshold": 0.345
}
```

When no model is loaded every field except `model_loaded: false` is `null`. If the
registry was unreachable at startup, `model_version` is the alias name and
`version_resolved` is `false`. An API that predates the endpoint answers 404; the Model
page then says so instead of guessing.

## Known backend gaps

These are shown as such in the UI; nothing is mocked:

- No explanation endpoint. Per-transaction SHAP values would be exact for the Random
  Forest (`shap.TreeExplainer`), but need the `shap` package in the production API. Suggested:
  `POST /api/v1/explain` with a `TransactionInput` body →
  `{ base_value, fraud_probability, contributions: [{ feature, value, shap_value }] }`
  (no persistence). A global mean-|SHAP| table exists offline
  (`artifacts/shap_feature_importance.csv`, 500 validation rows); it is not served by the API.
- Alerts store only the current status and review flag: no review history, reviewer,
  timestamps of changes or notes. Resolving an alert does not record a ground-truth label.
- `/transactions` has no server-side search beyond exact ID lookup, no sorting or date
  range, and no decision filter of its own (the predictions endpoint is used instead).
- One shared sign-in, no individual accounts, roles or audit trail. Settings is disabled.
- Ground-truth labels (`PUT /monitoring/labels/{id}`) cannot be recorded from the
  dashboard: the UI has no label workflow, so the proxy does not allow `PUT`.
- No notifications endpoint; the bell shows the real `OPEN` alert count from `/alerts`.
- No endpoint to read back a prediction's ground-truth label.
- `/monitoring/metrics` counters and inference latency are per-process and reset when the
  API restarts. Latency counts every scored transaction (`sample_size`) and the requests
  they came in (`request_count`); a batch row is weighted at its request's per-row time.
- No all-time prediction aggregate: average/min/max fraud probability exist only per
  window (max 365d). A suggested endpoint is `GET /monitoring/predictions/totals` →
  `{ total_predictions, fraud_count, legitimate_count, average_fraud_probability,
  first_prediction_at, last_prediction_at }` computed with SQL aggregates.
- No all-time time series: the summary timeline is limited to one window (hourly up to
  48h, daily beyond) and returns only non-empty buckets.

## Production

Vercel builds this directory natively (root directory `frontend`, no `vercel.json` needed; Node 24
from `engines`). Setup, variables and limits:
[../docs/deployment.md](../docs/deployment.md#3-dashboard-on-vercel). `npm run build && npm start`
runs the same build on any Node host.

- `next.config.ts` sends the security headers: a Content-Security-Policy (same-origin only;
  `'unsafe-inline'` for the Next.js bootstrap scripts and chart styles) and HSTS in production,
  plus `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`
  and COOP.
- `GET /healthz` reports only that the server is up; it never calls the API.
- The [sign-in](#sign-in) is the only gate in front of scoring and alert changes.

## Scripts

| Script | |
| --- | --- |
| `npm run dev` | Development server on port 3200 |
| `npm run build` / `npm start` | Production build / server on port 3200 |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript) |
| `npm run typecheck` | `next typegen && tsc --noEmit` |
| `npm test` | Vitest (jsdom; the proxy tests run in the node environment) |
