"""Migrate the local MLflow store (SQLite + ./mlruns) to the PostgreSQL-backed MLflow server.

Why: the local store records artifact locations as absolute Windows paths
(``file:C:/.../mlruns/...``) that do not exist inside containers. The server
stores metadata in PostgreSQL and serves artifacts itself, so every client
(API container, laptop, CI) resolves models the same way (``mlflow-artifacts:/``).

What it does (metadata step):
1. Requires the target schema to exist at the same Alembic revision as the
   source (start the MLflow server once; it creates the schema).
2. Copies every row, table by table in foreign-key order, in ONE transaction:
   runs, metrics, params, tags, logged models, registered models, versions and
   aliases keep their original ids, so version numbers and the champion alias
   are preserved. Rows already present in the target (the server's own
   "Default" experiment / workspace) are left as they are.
3. Rewrites the artifact root ``file:<...>/mlruns`` -> ``mlflow-artifacts:``
   in every text column. Nothing else is changed.
4. Moves PostgreSQL sequences past the copied ids.

Artifacts are copied separately (see README: "MLflow migration").

Usage:
    python -m scripts.migrate_mlflow_registry --dry-run
    python -m scripts.migrate_mlflow_registry
    python -m scripts.migrate_mlflow_registry --validate-only --tracking-uri http://127.0.0.1:5050

The source database is only read. Back it up first anyway.
"""

import argparse
import json
import os
import sys
from pathlib import Path

import sqlalchemy as sa
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
NEW_ARTIFACT_ROOT = "mlflow-artifacts:"
MODEL_NAME = "fraud-detection-random-forest"
MODEL_ALIAS = "champion"


def default_target_url() -> str:
    load_dotenv(PROJECT_ROOT / ".env")
    user = os.getenv("MLFLOW_DB_USER", "mlflow")
    password = os.getenv("MLFLOW_DB_PASSWORD")
    if not password:
        sys.exit("MLFLOW_DB_PASSWORD is not set (.env).")
    host = os.getenv("MLFLOW_DB_HOST", "localhost")
    # From the host: published port (DB_HOST_PORT, 5433). From a container on
    # the compose network: MLFLOW_DB_HOST=db MLFLOW_DB_PORT=5432.
    port = os.getenv("MLFLOW_DB_PORT") or os.getenv("DB_HOST_PORT", "5433")
    name = os.getenv("MLFLOW_DB_NAME", "mlflow")
    return sa.engine.URL.create(
        "postgresql+psycopg2", user, password, host, int(port), name
    ).render_as_string(hide_password=False)


def detect_old_root(source: sa.Engine) -> str:
    """Common artifact root of all experiments, e.g. ``file:C:/proj/mlruns``."""
    with source.connect() as conn:
        locations = conn.execute(sa.text("SELECT artifact_location FROM experiments")).scalars()
        roots = {loc.rsplit("/", 1)[0] for loc in locations if loc and loc.startswith("file:")}
    if len(roots) != 1:
        sys.exit(f"Expected one local artifact root, found: {sorted(roots)}")
    return roots.pop()


def _convert(value, column: sa.Column, old_root: str):
    if value is None:
        return None
    if isinstance(value, str):
        value = value.replace(old_root, NEW_ARTIFACT_ROOT)
        if isinstance(column.type, sa.JSON):
            return json.loads(value)
        return value
    if isinstance(column.type, sa.Boolean):
        return bool(value)
    return value


def _pk_tuple(row: dict, pk_columns: list[str]) -> tuple:
    return tuple(row[c] for c in pk_columns)


def migrate(source_url: str, target_url: str, dry_run: bool) -> None:
    source = sa.create_engine(source_url)
    target = sa.create_engine(target_url)

    src_meta, tgt_meta = sa.MetaData(), sa.MetaData()
    src_meta.reflect(source)
    tgt_meta.reflect(target)

    with source.connect() as s, target.connect() as t:
        src_rev = s.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
        tgt_rev = t.execute(sa.text("SELECT version_num FROM alembic_version")).scalar()
    if src_rev != tgt_rev:
        sys.exit(
            f"Schema revision mismatch: source {src_rev} vs target {tgt_rev}. "
            "Use the same MLflow version on both sides."
        )
    print(f"Schema revision: {src_rev} (match)")

    old_root = detect_old_root(source)
    print(f"Artifact root rewrite: {old_root!r} -> {NEW_ARTIFACT_ROOT!r}")

    summary = []
    with source.connect() as s, target.begin() as t:  # one transaction for all writes
        for table in tgt_meta.sorted_tables:
            if table.name == "alembic_version" or table.name not in src_meta.tables:
                continue
            src_rows = [dict(r._mapping) for r in s.execute(src_meta.tables[table.name].select())]
            if not src_rows:
                continue
            pk = [c.name for c in table.primary_key.columns]
            existing = (
                {
                    _pk_tuple(dict(r._mapping), pk)
                    for r in t.execute(sa.select(*[table.c[c] for c in pk]))
                }
                if pk
                else set()
            )

            to_insert = []
            for row in src_rows:
                converted = {
                    name: _convert(value, table.c[name], old_root)
                    for name, value in row.items()
                    if name in table.c
                }
                if pk and _pk_tuple(converted, pk) in existing:
                    continue
                to_insert.append(converted)

            if to_insert and not dry_run:
                t.execute(table.insert(), to_insert)
            summary.append(
                (table.name, len(src_rows), len(to_insert), len(src_rows) - len(to_insert))
            )

        if not dry_run:
            _reset_sequences(t, tgt_meta)

        leftovers = _remaining_local_paths(t, tgt_meta) if not dry_run else []
        if dry_run:
            t.rollback()

    print(f"\n{'table':32} {'source':>7} {'inserted':>9} {'kept':>5}")
    for name, n_src, n_ins, n_kept in summary:
        print(f"{name:32} {n_src:7} {n_ins:9} {n_kept:5}")
    if leftovers:
        print("\nText still referencing local paths (informational, e.g. source file names):")
        for item in leftovers:
            print("  ", item)
    print("\nDRY RUN - nothing was written." if dry_run else "\nMetadata migration committed.")


def _reset_sequences(conn: sa.Connection, meta: sa.MetaData) -> None:
    for table in meta.sorted_tables:
        pk = list(table.primary_key.columns)
        if len(pk) != 1 or not isinstance(pk[0].type, sa.Integer):
            continue
        seq = conn.execute(
            sa.text("SELECT pg_get_serial_sequence(:t, :c)"), {"t": table.name, "c": pk[0].name}
        ).scalar()
        if seq:
            conn.execute(
                sa.text(
                    f"SELECT setval(:s, COALESCE((SELECT MAX({pk[0].name}) "
                    f"FROM {table.name}), 0) + 1, false)"
                ),
                {"s": seq},
            )


def _remaining_local_paths(conn: sa.Connection, meta: sa.MetaData) -> list[str]:
    found = []
    for table in meta.sorted_tables:
        for column in table.columns:
            if isinstance(column.type, sa.String):
                count = conn.execute(
                    sa.select(sa.func.count()).where(
                        column.like("%:/dilkash%") | column.like("%:\\\\dilkash%")
                    )
                ).scalar()
                if count:
                    found.append(f"{table.name}.{column.name}: {count} value(s)")
    return found


def validate(tracking_uri: str, compare_with_local: bool) -> None:
    """Check the champion alias and that the served model scores like the local one."""
    os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")
    import mlflow
    import mlflow.sklearn
    import numpy as np
    import pandas as pd
    from mlflow.tracking import MlflowClient

    client = MlflowClient(tracking_uri=tracking_uri, registry_uri=tracking_uri)
    version = client.get_model_version_by_alias(MODEL_NAME, MODEL_ALIAS)
    versions = client.search_model_versions(f"name='{MODEL_NAME}'")
    runs = client.search_runs([e.experiment_id for e in client.search_experiments()])
    print(
        f"Registry: {MODEL_NAME} versions={sorted(int(v.version) for v in versions)} "
        f"@{MODEL_ALIAS} -> v{version.version} (run {version.run_id}); runs={len(runs)}"
    )

    mlflow.set_tracking_uri(tracking_uri)
    served = mlflow.sklearn.load_model(f"models:/{MODEL_NAME}@{MODEL_ALIAS}")

    features = [f"V{i}" for i in range(1, 29)] + ["Time_Hours", "Log_Amount"]
    # The first 60k rows contain enough real fraud cases; reading less keeps memory low.
    raw = pd.read_csv(PROJECT_ROOT / "data/raw/creditcard.csv", nrows=60_000)
    sample = pd.concat([raw[raw.Class == 1].head(100), raw[raw.Class == 0].head(400)])
    X = sample.assign(Time_Hours=sample.Time / 3600, Log_Amount=np.log1p(sample.Amount))[features]
    served_proba = served.predict_proba(X)[:, 1]
    print(
        f"Served model scored {len(X)} real rows; mean fraud probability "
        f"(fraud rows)={served_proba[:100].mean():.4f}, "
        f"(legit rows)={served_proba[100:].mean():.4f}"
    )

    if compare_with_local:
        mlflow.set_tracking_uri(f"sqlite:///{(PROJECT_ROOT / 'mlflow.db').as_posix()}")
        local = mlflow.sklearn.load_model(f"models:/{MODEL_NAME}@{MODEL_ALIAS}")
        local_proba = local.predict_proba(X)[:, 1]
        identical = np.array_equal(served_proba, local_proba)
        print(f"Identical to local champion predictions: {identical}")
        if not identical:
            sys.exit("Validation FAILED: served model differs from the local champion.")
    print("Validation passed.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source-db", default=str(PROJECT_ROOT / "mlflow.db"))
    parser.add_argument("--target-url", default=None, help="Default: built from .env")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--tracking-uri", default="http://127.0.0.1:5050")
    parser.add_argument("--no-compare", action="store_true", help="Skip local-model comparison")
    args = parser.parse_args()

    if args.validate_only:
        validate(args.tracking_uri, compare_with_local=not args.no_compare)
        return

    source_path = Path(args.source_db)
    if not source_path.exists():
        sys.exit(f"Source database not found: {source_path}")
    # Read-only SQLite connection: the source can never be modified.
    source_url = f"sqlite:///file:{source_path.as_posix()}?mode=ro&uri=true"
    migrate(source_url, args.target_url or default_target_url(), args.dry_run)


if __name__ == "__main__":
    main()
