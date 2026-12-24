# Production Deployment Guide

The API and PostgreSQL run on **Render** (native Python runtime, [render.yaml](../render.yaml));
the dashboard runs on **Vercel**. The settings below use the free plans.

Status: the start command, migrations, API key, bundled model and dashboard were tested locally.
**Nothing has been deployed yet**, so steps on Render and Vercel are *not verified*.

```text
 browser ─HTTPS─▶ Vercel: dashboard (sign-in) ─HTTPS + X-API-Key─▶ Render: API ─private─▶ Render: PostgreSQL
```

## 1. Before you start

- Commit and push everything to `main`, including `model_bundle/` and `render.yaml`. Both hosts
  build from Git.
- Check that the GitHub Actions CI run on `main` is green: Render waits for it.
- Pick a region. It **cannot be changed later**. `render.yaml` uses `oregon` for the service and
  the database; to use another (`ohio`, `virginia`, `frankfurt`, `singapore`), edit both.

## 2. API and database on Render

1. In the Render Dashboard choose **New > Blueprint** and select this repository. Render reads
   `render.yaml` and creates the `fraudguard-api` service and the `fraudguard-db` database.
2. Wait for the deploy. `scripts/start_api.sh` creates the tables, then starts the API.
3. Note the service URL, `https://<api>.onrender.com`, and copy the generated `API_KEY` from the
   service's **Environment** page.

| Variable | Set by | Value |
|---|---|---|
| `DATABASE_URL` | Blueprint | the database's connection string |
| `API_KEY` | Blueprint | random, generated once |
| `PYTHON_VERSION` | Blueprint | `3.14.2`, the version that saved the model |
| `API_AUTH_REQUIRED` | Blueprint | `true`: the API refuses to start without a key |
| `MODEL_SOURCE` | Blueprint | `bundled`: champion version 1, threshold 0.345, no MLflow |
| `PORT` | Render | read by the start script |

The start script also limits numeric libraries to one thread to fit 512 MB. If you create the
service by hand instead, use build command `pip install -r requirements/prod.txt`, start command
`bash scripts/start_api.sh`, health check path `/api/v1/health`, and set `PYTHON_VERSION`,
`DATABASE_URL` (the **internal** URL) and `API_KEY` yourself.

Check it:

```bash
curl https://<api>.onrender.com/api/v1/health                                    # model_loaded true
curl -o /dev/null -w '%{http_code}\n' https://<api>.onrender.com/api/v1/model    # 401
curl -H "X-API-Key: <key>" https://<api>.onrender.com/api/v1/model               # version 1, 0.345
```

## 3. Dashboard on Vercel

1. On your machine run `npm run hash-password` in `frontend/`. It prints a password hash and a
   session secret. Use a long, unique password.
2. Import the repository in Vercel and set **Root Directory** to `frontend`. Vercel detects
   Next.js; no build settings are needed.
3. Add these variables for the **Production** environment only, so preview deployments cannot
   write to production data. Then deploy.

| Variable | Value |
|---|---|
| `BACKEND_API_URL` | `https://<api>.onrender.com` |
| `BACKEND_API_KEY` | the `API_KEY` from Render |
| `DASHBOARD_USERNAME` | the sign-in name |
| `DASHBOARD_PASSWORD_HASH`, `DASHBOARD_SESSION_SECRET` | printed in step 1 |

Never give any of these a `NEXT_PUBLIC_` name: that would publish them in browser code.
`NEXT_PUBLIC_API_BASE_URL` and `DASHBOARD_SESSION_MINUTES` are optional. Leave
`DASHBOARD_CLIENT_IP_HEADER` unset: Vercel overwrites `X-Forwarded-For` with the visitor's address.

4. In the project's **Firewall**, add a rate-limit rule for the path `/api/auth/login`, for example
   10 requests per IP per 10 minutes. The dashboard's own limits are per server instance, and
   Vercel can run several (see [Sign-in](../frontend/README.md#sign-in)). The Hobby plan includes one
   such rule.
5. Open the site, sign in, and check that the header shows **Connected** and Model Intelligence
   shows version 1 with threshold 0.345.

## 4. Operating

| Task | How |
|---|---|
| Deploy | push to `main`; Render waits for CI, Vercel deploys on its own |
| Roll back code | roll back to an earlier deploy in each dashboard; database migrations are not reverted |
| Apply a migration | commit it; the next API start applies it. Keep it compatible with the running version |
| Rotate the API key | change `API_KEY` on Render and `BACKEND_API_KEY` on Vercel, then redeploy both |
| Change the dashboard password | new `DASHBOARD_PASSWORD_HASH` on Vercel, then redeploy; signs everyone out |
| Logs | the **Logs** page of each service |

## 5. Limits of the free plans

- **The free database is deleted.** It expires 30 days after creation, followed by a 14-day grace
  period to upgrade. It holds 1 GB and has no backups. Once it expires, the API cannot start.
- **Cold starts.** The API sleeps after 15 minutes without traffic and takes about a minute or more
  to wake. Until then the dashboard shows it as unavailable, because its proxy waits 20 seconds.
- **Small instance:** 512 MB and 0.1 CPU. Expect slow scoring; keep batches small.
- **No persistent disk:** log files and drift reports are lost on every restart.
- **No drift checks:** they need `data/raw/creditcard.csv`, which is not in Git. Do not add it:
  building the reference needs about 600 MB of memory.
- Held-out evaluation results (`artifacts/final_test_results.json`) are not in Git either, so the
  dashboard shows them as unavailable.
- Prometheus and Grafana are not deployed. `/metrics` works with the API key.
- Check that your use fits Vercel's Hobby plan terms.

## 6. Backup and recovery

<a id="backup-and-recovery"></a>
The free database has no backups. To take one, add your IP address to the database's access
control in the Render Dashboard, then use the **external** URL and remove the address afterwards:

```bash
pg_dump -Fc -f fraud_detection.dump "<external URL>?sslmode=require"
pg_restore --no-owner --exit-on-error -d "<URL of an EMPTY database>" fraud_detection.dump
```

A later Blueprint sync resets the access list to `render.yaml` (no outside connections). Use
client tools of the same or a newer major version than the server (16), and never restore into a
database that already has data.

## 7. Security checklist

- [ ] No secret in Git; `API_KEY` generated by Render; long, unique dashboard password.
- [ ] `/api/v1/model` answers 401 without the key.
- [ ] The dashboard redirects to `/login` when signed out, and its responses carry
      `Content-Security-Policy` and `Strict-Transport-Security`.
- [ ] Vercel variables set for Production only; firewall rule on `/api/auth/login` active.
- [ ] Database access list empty.
- [ ] One shared sign-in and one shared API key, without an audit trail: add an identity provider
      before giving several people access.
