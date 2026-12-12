# syntax=docker/dockerfile:1
# MLflow tracking server + model registry, PostgreSQL-backed.
# Same MLflow version as the API client (3.18.1); the official image lacks psycopg2.
FROM python:3.14.2-slim

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONUNBUFFERED=1 \
    MLFLOW_DISABLE_AGENT_HINT=1

RUN pip install --no-compile mlflow==3.18.1 psycopg2-binary==2.9.13 \
 && groupadd --system --gid 10002 mlflow \
 && useradd --system --uid 10002 --gid mlflow --create-home --home-dir /home/mlflow mlflow \
 && mkdir -p /mlartifacts && chown mlflow:mlflow /mlartifacts

USER mlflow
WORKDIR /home/mlflow
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=300s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/health', timeout=4)"]

# Configuration comes from MLFLOW_* environment variables (see docker-compose.yml),
# so the database password never appears on the command line.
CMD ["mlflow", "server"]
