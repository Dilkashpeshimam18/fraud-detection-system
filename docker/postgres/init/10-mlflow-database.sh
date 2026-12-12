#!/bin/sh
# Create the MLflow role and database (idempotent).
# Runs automatically only when the PostgreSQL volume is first initialised; for an
# existing volume run it once with:
#   docker compose exec db sh /docker-entrypoint-initdb.d/10-mlflow-database.sh
set -eu
: "${MLFLOW_DB_NAME:=mlflow}"
: "${MLFLOW_DB_USER:=mlflow}"
: "${MLFLOW_DB_PASSWORD:?MLFLOW_DB_PASSWORD must be set}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
     -v mlflow_user="$MLFLOW_DB_USER" -v mlflow_pass="$MLFLOW_DB_PASSWORD" -v mlflow_db="$MLFLOW_DB_NAME" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'mlflow_user', :'mlflow_pass')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'mlflow_user')\gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'mlflow_db', :'mlflow_user')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'mlflow_db')\gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'mlflow_db')\gexec
SQL
echo "MLflow database '$MLFLOW_DB_NAME' and role '$MLFLOW_DB_USER' are ready."
