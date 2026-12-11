from mlflow.tracking import MlflowClient

from src.models.experiment_tracking import initialize_mlflow
from src.config.mlflow_config import (
    MLFLOW_TRACKING_URI,
    EXPERIMENT_NAME,
    MODEL_NAME,
)

initialize_mlflow()

client = MlflowClient()

print("\n--- MLflow Configuration ---")
print("Tracking URI:", MLFLOW_TRACKING_URI)
print("Experiment:", EXPERIMENT_NAME)
print("Model name:", MODEL_NAME)

print("\n--- Registered Models ---")

models = client.search_registered_models()

if not models:
    print("No registered models found.")
else:
    for model in models:
        print("Name:", model.name)

        for version in model.latest_versions:
            print("Version:", version.version)
            print("Status:", version.status)

print("\n--- Recent Experiment Runs ---")

experiment = client.get_experiment_by_name(EXPERIMENT_NAME)

if experiment is None:
    print("Experiment not found.")
else:
    runs = client.search_runs(
        experiment_ids=[experiment.experiment_id],
        max_results=5,
        order_by=["attributes.start_time DESC"],
    )

    for run in runs:
        print("Run ID:", run.info.run_id)
        print("Status:", run.info.status)
        print("Metrics:", run.data.metrics)
