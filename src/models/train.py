"""Model training.

Planned: Logistic Regression, Random Forest and XGBoost classifiers, plus an
Isolation Forest anomaly-detection experiment, all tracked with MLflow.
"""

import joblib
from pathlib import Path

from sklearn.ensemble import RandomForestClassifier

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def initialize_random_forest(
    n_estimators: int = 200,
    max_depth=None,
    class_weight: str = "balanced",
    random_state: int = 42,
):
    """
    Initialize Balanced Random Forest classifier.
    """

    model = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=max_depth,
        min_samples_split=2,
        min_samples_leaf=1,
        class_weight=class_weight,
        random_state=random_state,
        n_jobs=-1,
    )

    return model


def train_model(model, X_train, y_train):
    """
    Train the supplied ML model.
    """

    if X_train.empty or y_train.empty:
        raise ValueError("Training data cannot be empty.")

    if len(X_train) != len(y_train):
        raise ValueError("X_train and y_train must have equal lengths.")

    model.fit(X_train, y_train)

    return model


def save_model(model, filename="random_forest_candidate.pkl"):
    """
    Save trained model to artifacts directory.
    """

    artifacts_dir = PROJECT_ROOT / "artifacts"
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    model_path = artifacts_dir / filename

    joblib.dump(model, model_path)

    return model_path
