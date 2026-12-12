"""MLflow tracking / registry configuration.

``MLFLOW_TRACKING_URI`` selects the tracking server and model registry:

- unset (local development default): the project's SQLite store ``mlflow.db``;
- Docker / production: the MLflow server, e.g. ``http://mlflow:5000``, which is
  backed by PostgreSQL and serves model artifacts itself (``mlflow-artifacts:/``).
"""

import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]

# Same source as the database settings; real environment variables take precedence.
load_dotenv(PROJECT_ROOT / ".env")

LOCAL_TRACKING_URI = f"sqlite:///{(PROJECT_ROOT / 'mlflow.db').as_posix()}"

MLFLOW_TRACKING_URI = os.getenv("MLFLOW_TRACKING_URI") or LOCAL_TRACKING_URI

EXPERIMENT_NAME = "real-time-fraud-detection"

MODEL_NAME = "fraud-detection-random-forest"
