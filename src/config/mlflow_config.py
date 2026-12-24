"""MLflow tracking / registry configuration.

``MLFLOW_TRACKING_URI`` selects the tracking server and model registry:

- unset (local development default): the project's SQLite store ``mlflow.db``;
- otherwise: an MLflow server, e.g. ``http://127.0.0.1:5050``, that serves model
  artifacts itself (``mlflow-artifacts:/``).

Not used in production: there the API serves the bundled model (``MODEL_SOURCE``).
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
