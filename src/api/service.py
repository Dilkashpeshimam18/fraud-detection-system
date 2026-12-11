"""Fraud prediction service wrapping the MLflow-registered champion model."""

import logging

import numpy as np
import pandas as pd
from mlflow.tracking import MlflowClient

from src.api.schemas import TransactionInput
from src.config.mlflow_config import MODEL_NAME
from src.models.experiment_tracking import (
    initialize_mlflow,
    load_registered_model,
)

logger = logging.getLogger(__name__)

MODEL_ALIAS = "champion"


class FraudPredictionService:
    """Load the champion model once and score individual transactions."""

    def __init__(self) -> None:
        initialize_mlflow()

        self.model = load_registered_model()

        self.threshold = 0.345

        self.model_name = MODEL_NAME
        self.model_version = self._resolve_model_version()

        self.features = [f"V{i}" for i in range(1, 29)] + [
            "Time_Hours",
            "Log_Amount",
        ]

    @staticmethod
    def _resolve_model_version() -> str:
        """Return the registry version behind the champion alias.

        Falls back to the alias name if the registry cannot be queried, so a
        registry metadata problem never blocks serving the already-loaded model.
        """
        try:
            version = MlflowClient().get_model_version_by_alias(MODEL_NAME, MODEL_ALIAS)
            return str(version.version)
        except Exception:
            logger.warning("Could not resolve model version for alias '%s'.", MODEL_ALIAS)
            return MODEL_ALIAS

    def prepare_transaction(self, transaction: TransactionInput) -> pd.DataFrame:
        """Build the model's feature row from a raw transaction."""
        data = transaction.model_dump()

        data["Time_Hours"] = data["Time"] / 3600

        data["Log_Amount"] = np.log1p(data["Amount"])

        data.pop("Time")
        data.pop("Amount")

        return pd.DataFrame(
            [[data[feature] for feature in self.features]],
            columns=self.features,
        )

    def predict(self, transaction: TransactionInput) -> dict:
        """Score one transaction and apply the decision threshold."""
        X = self.prepare_transaction(transaction)

        probability = float(self.model.predict_proba(X)[0, 1])

        prediction = int(probability >= self.threshold)

        return {
            "fraud_probability": probability,
            "prediction": prediction,
            "decision": ("FRAUD" if prediction == 1 else "LEGITIMATE"),
            "threshold": self.threshold,
        }
