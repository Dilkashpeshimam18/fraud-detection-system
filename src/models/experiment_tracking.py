import mlflow
import mlflow.sklearn

from mlflow.tracking import MlflowClient

from src.config.mlflow_config import (
    MLFLOW_TRACKING_URI,
    EXPERIMENT_NAME,
    MODEL_NAME,
)


def initialize_mlflow():

    mlflow.set_tracking_uri(MLFLOW_TRACKING_URI)

    mlflow.set_experiment(EXPERIMENT_NAME)


def log_experiment(model, threshold, metrics):

    params = model.get_params()

    with mlflow.start_run() as run:

        mlflow.log_params(params)

        mlflow.log_param(
            "decision_threshold",
            threshold,
        )

        mlflow.log_metrics(metrics)

        mlflow.set_tag(
            "model_type",
            "Balanced Random Forest",
        )

        mlflow.set_tag(
            "evaluation_split",
            "validation",
        )

        # MLflow 3: capture the logged model information
        model_info = mlflow.sklearn.log_model(
            sk_model=model,
            name="fraud_detection_model",
            skops_trusted_types=["sklearn.tree._tree.Tree"],
        )

        run_id = run.info.run_id
        model_uri = model_info.model_uri

    print("Experiment logged successfully.")
    print("Run ID:", run_id)
    print("Model URI:", model_uri)

    return run_id, model_uri


def register_model(model_uri):

    registered_model = mlflow.register_model(
        model_uri=model_uri,
        name=MODEL_NAME,
    )

    client = MlflowClient()

    client.set_model_version_tag(
        name=MODEL_NAME,
        version=registered_model.version,
        key="validation_status",
        value="evaluated",
    )

    client.set_registered_model_alias(
        name=MODEL_NAME,
        alias="champion",
        version=registered_model.version,
    )

    print("Model registered successfully.")
    print("Model name:", MODEL_NAME)
    print("Model version:", registered_model.version)
    print("Alias: champion")

    return registered_model.version


def load_registered_model():

    model_uri = f"models:/{MODEL_NAME}@champion"

    model = mlflow.sklearn.load_model(model_uri)

    print("Registered model loaded successfully.")

    return model
