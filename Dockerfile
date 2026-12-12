# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# Fraud Detection API - production image
#
# Python 3.14.2 matches the environment the registered champion model was
# serialised in (scikit-learn 1.9.1, numpy 2.5.5, scipy 1.18.1). Those numpy /
# scipy releases have no Python 3.11 wheels, and scikit-learn models must be
# loaded with the versions that saved them, so the runtime was upgraded from
# 3.11. The source stays Python 3.11-compatible.
# ---------------------------------------------------------------------------
ARG PYTHON_VERSION=3.14.2

FROM python:${PYTHON_VERSION}-slim AS builder
ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
COPY requirements/prod.txt /tmp/requirements.txt
RUN pip install --no-compile -r /tmp/requirements.txt


FROM python:${PYTHON_VERSION}-slim AS runtime
LABEL org.opencontainers.image.title="fraud-detection-api" \
      org.opencontainers.image.description="Real-time fraud detection API (FastAPI + MLflow champion model)"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app \
    LOGS_DIR=/app/logs \
    MONITORING_REPORT_DIR=/app/monitoring-data \
    MLFLOW_DISABLE_AGENT_HINT=1

RUN groupadd --system --gid 10001 app \
 && useradd --system --uid 10001 --gid app --create-home --home-dir /home/app app

WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
COPY alembic.ini pyproject.toml ./
COPY alembic ./alembic
COPY src ./src
COPY scripts ./scripts

# Application code stays root-owned (read-only for the app user); only the
# log and monitoring directories are writable. Named volumes mounted there
# inherit this ownership.
RUN mkdir -p /app/logs /app/monitoring-data /app/data/raw /app/artifacts \
 && chown app:app /app/logs /app/monitoring-data

USER app
EXPOSE 8000

# Healthy only when the API answers AND the champion model is loaded.
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
  CMD ["python", "-c", "import json,sys,urllib.request; r=json.load(urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=4)); sys.exit(0 if r.get('model_loaded') else 1)"]

# One worker per container: Prometheus metrics are process-local, so scale
# with more containers rather than more workers.
CMD ["uvicorn", "src.api.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
