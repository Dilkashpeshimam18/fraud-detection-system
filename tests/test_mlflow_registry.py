import pandas as pd

from src.models.experiment_tracking import (
    initialize_mlflow,
    load_registered_model,
)


def test_registered_model_prediction():

    initialize_mlflow()

    model = load_registered_model()

    X = pd.DataFrame(
        [[0.1] * 30],
        columns=[
            "V1",
            "V2",
            "V3",
            "V4",
            "V5",
            "V6",
            "V7",
            "V8",
            "V9",
            "V10",
            "V11",
            "V12",
            "V13",
            "V14",
            "V15",
            "V16",
            "V17",
            "V18",
            "V19",
            "V20",
            "V21",
            "V22",
            "V23",
            "V24",
            "V25",
            "V26",
            "V27",
            "V28",
            "Time_Hours",
            "Log_Amount",
        ],
    )

    probabilities = model.predict_proba(X)

    assert probabilities.shape == (1, 2)
    assert 0 <= probabilities[0][1] <= 1
