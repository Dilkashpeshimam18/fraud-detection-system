# FraudGuard — Fraud Detection & Intelligence Platform (frontend)

Web console for the Real-Time Fraud Detection API (`src/api` in the repository root).
Next.js App Router, TypeScript (strict), CSS Modules + CSS variables, TanStack Query,
Axios, React Hook Form + Zod, Recharts, Lucide icons and Sonner toasts.

The frontend is independent of the backend Compose files: it runs with Node and talks to
any reachable fraud API.

## Requirements

- Node.js 24 (`.nvmrc`). Tested with 24.13.0 / npm 11.6.2.
  `jsdom` is pinned to 29.x because jsdom 31 requires Node ≥ 24.15.
- A running fraud API, for example the development Docker stack on `http://127.0.0.1:8080`.

## Start

```bash
cd frontend
npm install
cp .env.example .env.local      # adjust if your API is elsewhere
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
| `BACKEND_API_KEY` | server only | Sent as `X-API-Key`; only needed behind the production Caddy proxy. |

There is deliberately **no** `NEXT_PUBLIC_API_KEY`: anything prefixed `NEXT_PUBLIC_` is
compiled into the JavaScript bundle and visible to every visitor.

## Architecture

```
Browser ──(same origin)──> /api/backend/<path>  (Next.js route handler, server)
                               │  allow-listed methods GET/POST/PATCH/PUT
                               │  path segments [A-Za-z0-9_.-], no traversal
                               │  adds X-API-Key from BACKEND_API_KEY (if set)
                               │  20 s upstream timeout -> 504, unreachable -> 502
                               ▼
                        BACKEND_API_URL/api/v1/<path>   (FastAPI)
```

Why a proxy: the API ships with CORS disabled (`CORS_ALLOWED_ORIGINS` empty, preflight
returns 405) and, in production, requires an API key at the Caddy proxy. Forwarding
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

## Backend endpoints used

| Endpoint | Used by |
| --- | --- |
| `GET /health` | Connection status, system status |
| `GET /transactions` | Transactions page (pagination) |
| `GET /alerts`, `PATCH /alerts/{id}` | Alerts page (status filter, update dialog), header bell (open count) |
| `GET /monitoring/health` | System status (503 body = degraded, shown rather than treated as an error) |
| `GET /monitoring/predictions/summary` | Overview (24 h), Model Intelligence (30 d) |
| `GET /monitoring/performance` | Model Intelligence (offline holdout + live metrics) |
| `GET /monitoring/drift`, `GET /monitoring/drift/history` | Monitoring & Drift |

Service functions also exist for `POST /predict`, `POST /predict/batch`,
`GET /predictions[/{id}]`, `GET /transactions/{id}`, `GET /alerts/{id}`,
`GET /monitoring/metrics`, `POST /monitoring/drift/run` and
`PUT /monitoring/labels/{id}`, for upcoming milestones.

## Known backend gaps

These are shown as such in the UI; nothing is mocked:

- No model-metadata endpoint (registry alias, loaded version, load time, features).
  The Model page uses only the model name/version/threshold on stored predictions and
  the offline holdout results from `/monitoring/performance`.
- No authentication or users; the profile area is a labelled demo placeholder and
  Settings is disabled.
- No notifications endpoint; the bell shows the real `OPEN` alert count from `/alerts`.
- `/transactions` has no filters, search, sorting or date range.
- No endpoint to read back a prediction's ground-truth label.
- `/monitoring/metrics` counters are per-process and reset when the API restarts.

## Scripts

| Script | |
| --- | --- |
| `npm run dev` | Development server on port 3200 |
| `npm run build` / `npm start` | Production build / server on port 3200 |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript) |
| `npm run typecheck` | `next typegen && tsc --noEmit` |
| `npm test` | Vitest (jsdom; the proxy tests run in the node environment) |
