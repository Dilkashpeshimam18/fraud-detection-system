import mlflow
from mlflow.tracking import MlflowClient

from src.models.experiment_tracking import initialize_mlflow
from src.config.mlflow_config import MODEL_NAME

# The successful run from your diagnostic output
RUN_ID = "42258893680d4e8fa2ee626b6b9a576e"

initialize_mlflow()

client = MlflowClient()

print("Checking existing MLflow run...")

run = client.get_run(RUN_ID)

if run.info.status != "FINISHED":
    raise RuntimeError("Cannot register an unfinished run.")

print("Run status:", run.info.status)
print("Run metrics:", run.data.metrics)

# Verify that the model artifact exists
artifacts = client.list_artifacts(RUN_ID)

print("\nAvailable artifacts:")
for artifact in artifacts:
    print("-", artifact.path)

model_artifact = "fraud_detection_model"

if not any(a.path == model_artifact for a in artifacts):
    raise FileNotFoundError(f"Model artifact '{model_artifact}' not found in this run.")

# Register the existing model
model_uri = f"runs:/{RUN_ID}/{model_artifact}"

registered_model = mlflow.register_model(
    model_uri=model_uri,
    name=MODEL_NAME,
)

print("\nModel registered.")
print("Name:", registered_model.name)
print("Version:", registered_model.version)

# Assign champion alias
client.set_registered_model_alias(
    name=MODEL_NAME,
    alias="champion",
    version=registered_model.version,
)

print("Alias 'champion' assigned successfully.")
