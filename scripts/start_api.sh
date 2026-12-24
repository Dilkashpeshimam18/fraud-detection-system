#!/usr/bin/env bash
# Production start command of the API (Render's native Python runtime; see render.yaml).
#
# Applies pending migrations to DATABASE_URL, then serves the bundled champion.
# Migrations run here because Render's free plan has no pre-deploy command; if one
# fails, the API does not start and Render keeps the previous deploy running.
set -euo pipefail
cd "$(dirname "$0")/.."

# Safe defaults for a public host; real environment variables win. Without API_KEY
# the API refuses to start instead of being open to everyone.
export MODEL_SOURCE="${MODEL_SOURCE:-bundled}"
export API_AUTH_REQUIRED="${API_AUTH_REQUIRED:-true}"

# One thread per library and few malloc arenas: fits 512 MB RAM and a shared CPU.
export OMP_NUM_THREADS="${OMP_NUM_THREADS:-1}"
export OPENBLAS_NUM_THREADS="${OPENBLAS_NUM_THREADS:-1}"
export MKL_NUM_THREADS="${MKL_NUM_THREADS:-1}"
export NUMEXPR_NUM_THREADS="${NUMEXPR_NUM_THREADS:-1}"
export LOKY_MAX_CPU_COUNT="${LOKY_MAX_CPU_COUNT:-1}"
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"

python -m alembic upgrade head

# --workers 1 overrides WEB_CONCURRENCY: metrics are per process and each worker
# would load its own copy of the model.
exec python -m uvicorn src.api.main:app \
  --host 0.0.0.0 --port "${PORT:-8000}" --workers 1 --no-access-log
