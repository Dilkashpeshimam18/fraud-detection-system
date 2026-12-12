"""Point the ``champion`` alias at a registered model version (promotion / rollback).

The API loads ``models:/fraud-detection-random-forest@champion`` at startup,
so after promoting, restart the API (``docker compose restart api``).

    python -m scripts.promote_model --show
    python -m scripts.promote_model --version 2 --dry-run
    python -m scripts.promote_model --version 2          # asks for confirmation
    python -m scripts.promote_model --version 1 --yes    # rollback, no prompt

Uses MLFLOW_TRACKING_URI (e.g. http://127.0.0.1:5050 for the Docker registry).
Promotion never changes the decision threshold (0.345, fixed in the service).
"""

import argparse
import os
import sys

os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")

from mlflow.exceptions import MlflowException  # noqa: E402
from mlflow.tracking import MlflowClient  # noqa: E402

from src.config.mlflow_config import MLFLOW_TRACKING_URI, MODEL_NAME  # noqa: E402

ALIAS = "champion"


def current_champion(client: MlflowClient) -> str | None:
    try:
        return str(client.get_model_version_by_alias(MODEL_NAME, ALIAS).version)
    except MlflowException:
        return None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--version", help="registered version to promote")
    parser.add_argument("--show", action="store_true", help="list versions and exit")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--yes", action="store_true", help="skip the confirmation prompt")
    args = parser.parse_args()

    client = MlflowClient(tracking_uri=MLFLOW_TRACKING_URI, registry_uri=MLFLOW_TRACKING_URI)
    previous = current_champion(client)
    versions = sorted(
        client.search_model_versions(f"name='{MODEL_NAME}'"), key=lambda v: int(v.version)
    )
    print(f"Registry: {MLFLOW_TRACKING_URI.split('@')[-1]}")
    for v in versions:
        marker = f"  <- {ALIAS}" if str(v.version) == previous else ""
        print(f"  v{v.version}  status={v.status}  run={v.run_id}{marker}")
    if args.show or not args.version:
        return

    target = next((v for v in versions if str(v.version) == str(args.version)), None)
    if target is None:
        sys.exit(f"Version {args.version} of {MODEL_NAME} does not exist.")
    if target.status != "READY":
        sys.exit(f"Version {args.version} is {target.status}, not READY.")
    if str(args.version) == previous:
        print(f"{ALIAS} already points to v{previous}; nothing to do.")
        return

    print(f"Promote {MODEL_NAME} v{args.version} to @{ALIAS} (currently v{previous}).")
    if args.dry_run:
        print("DRY RUN - alias not changed.")
        return
    if not args.yes and input("Type 'promote' to continue: ").strip() != "promote":
        sys.exit("Aborted.")

    client.set_registered_model_alias(MODEL_NAME, ALIAS, str(args.version))
    print(f"@{ALIAS} -> v{current_champion(client)}. Rollback: --version {previous}")
    print("Restart the API to load it: docker compose restart api")


if __name__ == "__main__":
    main()
