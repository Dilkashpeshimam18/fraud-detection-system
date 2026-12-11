"""End-to-end offline training pipeline entry point.

Planned flow: ingest -> preprocess -> engineer features -> train ->
evaluate -> explain -> log to MLflow -> register best model.
Run with: python -m scripts.train_pipeline
"""

import sys
import json
from pathlib import Path

# Resolve project root
PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))

# Project modules
from src.preprocessing.pipeline import (
    load_dataset,
    remove_duplicates,
    chronological_split,
)

from src.features.engineering import create_features, split_features_target

from src.models.train import initialize_random_forest, train_model

from src.evaluation.threshold_optimization import optimize_threshold

from src.evaluation.metrics import evaluate_model

from src.models.experiment_tracking import (
    initialize_mlflow,
    log_experiment,
    register_model,
)


def main():

    print("=" * 60)
    print("REAL-TIME FRAUD DETECTION - TRAINING PIPELINE")
    print("=" * 60)

    # 1. Load dataset
    print("\n[1/8] Loading dataset...")

    dataset_path = PROJECT_ROOT / "data" / "raw" / "creditcard.csv"

    df = load_dataset(str(dataset_path))

    print("Original dataset:", df.shape)

    # 2. Remove duplicates
    print("\n[2/8] Removing duplicates...")

    df = remove_duplicates(df)

    print("Cleaned dataset:", df.shape)

    # 3. Chronological split
    print("\n[3/8] Splitting dataset...")

    train_df, val_df, test_df = chronological_split(df)

    print("Train:", train_df.shape)
    print("Validation:", val_df.shape)
    print("Test:", test_df.shape)

    # 4. Feature engineering
    print("\n[4/8] Engineering features...")

    train_features = create_features(train_df)
    val_features = create_features(val_df)

    X_train, y_train = split_features_target(train_features)
    X_val, y_val = split_features_target(val_features)

    # Preserve consistent feature order
    X_val = X_val[X_train.columns]

    print("Training features:", X_train.shape)
    print("Validation features:", X_val.shape)

    # 5. Model initialization and training
    print("\n[5/8] Training Balanced Random Forest...")

    model = initialize_random_forest(
        n_estimators=200, class_weight="balanced", random_state=42
    )

    model = train_model(model, X_train, y_train)

    print("Model training completed!")

    # 6. Validation predictions
    print("\n[6/8] Generating validation predictions...")

    y_val_prob = model.predict_proba(X_val)[:, 1]

    # 7. Threshold optimization
    print("\n[7/8] Optimizing validation threshold...")

    threshold_result = optimize_threshold(y_val, y_val_prob)

    best_threshold = threshold_result["threshold"]

    print("Selected threshold:", best_threshold)
    print("Validation precision:", threshold_result["precision"])
    print("Validation recall:", threshold_result["recall"])
    print("Validation F1:", threshold_result["f1_score"])

    # Validation metrics
    metrics = evaluate_model(y_val, y_val_prob, best_threshold)

    print("\nVALIDATION METRICS")

    for key, value in metrics.items():
        print(f"{key}: {value}")

    # 8. Log experiment to MLflow
    print("\n[8/9] Logging experiment to MLflow...")

    initialize_mlflow()

    mlflow_metrics = {
        "precision": metrics["precision"],
        "recall": metrics["recall"],
        "f1_score": metrics["f1_score"],
        "roc_auc": metrics["roc_auc"],
        "pr_auc": metrics["pr_auc"],
    }

    run_id, model_uri = log_experiment(
        model=model,
        threshold=best_threshold,
        metrics=mlflow_metrics,
    )

    print("\nRegistering model in MLflow...")

    model_version = register_model(model_uri)

    print("Registered model version:", model_version)

    print("MLflow Run ID:", run_id)

    # 8. Save candidate artifacts
    print("\n[8/8] Saving candidate artifacts...")

    artifacts_dir = PROJECT_ROOT / "artifacts"
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    import joblib

    model_path = artifacts_dir / "pipeline_candidate.pkl"

    joblib.dump(model, model_path)

    model_config = {
        "model_name": "Balanced Random Forest",
        "model_type": "RandomForestClassifier",
        "threshold": float(best_threshold),
        "n_estimators": 200,
        "class_weight": "balanced",
        "random_state": 42,
        "features": X_train.columns.tolist(),
        "preprocessing": {"Time_Hours": "Time / 3600", "Log_Amount": "log1p(Amount)"},
    }

    config_path = artifacts_dir / "pipeline_candidate_config.json"

    with open(config_path, "w") as file:
        json.dump(model_config, file, indent=4)

    metrics_path = artifacts_dir / "pipeline_candidate_metrics.json"

    with open(metrics_path, "w") as file:
        json.dump(metrics, file, indent=4)

    print("\nPipeline completed successfully!")

    print("Model:", model_path)
    print("Configuration:", config_path)
    print("Metrics:", metrics_path)

    print("\nTest dataset was not used for training or threshold selection.")


if __name__ == "__main__":
    main()
