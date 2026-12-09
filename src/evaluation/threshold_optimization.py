"""Decision threshold optimisation.

Planned: choose a probability threshold that balances fraud recall against
false-positive cost, instead of using the default 0.5.
"""

import numpy as np
import pandas as pd

from sklearn.metrics import (
    precision_recall_curve,
    precision_score,
    recall_score,
    f1_score,
)


def optimize_threshold(y_true, y_prob, min_precision=None, min_recall=None):

    y_true = np.asarray(y_true)
    y_prob = np.asarray(y_prob)

    if len(y_true) == 0 or len(y_true) != len(y_prob):
        raise ValueError("Invalid validation data.")

    if not np.isfinite(y_prob).all():
        raise ValueError("Probabilities contain invalid values.")

    if not np.isin(y_true, [0, 1]).all():
        raise ValueError("Target must contain only 0 and 1.")

    if len(np.unique(y_true)) != 2:
        raise ValueError("Both classes must be present.")

    if min_precision is not None and not 0 <= min_precision <= 1:
        raise ValueError("min_precision must be between 0 and 1.")

    if min_recall is not None and not 0 <= min_recall <= 1:
        raise ValueError("min_recall must be between 0 and 1.")

    precision, recall, thresholds = precision_recall_curve(y_true, y_prob)

    f1_scores = (
        2 * precision[:-1] * recall[:-1] / (precision[:-1] + recall[:-1] + 1e-10)
    )

    valid = np.ones(len(thresholds), dtype=bool)

    if min_precision is not None:
        valid &= precision[:-1] >= min_precision

    if min_recall is not None:
        valid &= recall[:-1] >= min_recall

    if not valid.any():
        raise ValueError("No threshold satisfies the requested constraints.")

    eligible_scores = np.where(valid, f1_scores, -1)

    best_index = int(np.argmax(eligible_scores))

    best_threshold = float(thresholds[best_index])

    return {
        "threshold": best_threshold,
        "precision": float(precision[best_index]),
        "recall": float(recall[best_index]),
        "f1_score": float(f1_scores[best_index]),
    }


def compare_thresholds(y_true, y_prob, threshold_list):

    rows = []

    for threshold in threshold_list:

        predictions = (np.asarray(y_prob) >= threshold).astype(int)

        rows.append(
            {
                "threshold": float(threshold),
                "precision": precision_score(y_true, predictions, zero_division=0),
                "recall": recall_score(y_true, predictions, zero_division=0),
                "f1_score": f1_score(y_true, predictions, zero_division=0),
            }
        )

    return pd.DataFrame(rows)
