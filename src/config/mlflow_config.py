from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]

MLFLOW_TRACKING_URI = f"sqlite:///{(PROJECT_ROOT / 'mlflow.db').as_posix()}"

EXPERIMENT_NAME = "real-time-fraud-detection"

MODEL_NAME = "fraud-detection-random-forest"
