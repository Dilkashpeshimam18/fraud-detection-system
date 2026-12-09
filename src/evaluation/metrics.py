"""Evaluation metrics.

Planned: Precision, Recall, F1, PR-AUC and ROC-AUC, plus confusion matrix
and curve plots (Matplotlib/Seaborn).
"""

import numpy as np

from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
    average_precision_score,
    accuracy_score,
)


def evaluate_model(y_true, y_prob, threshold=0.5):

    y_true = np.asarray(y_true)
    y_prob = np.asarray(y_prob)

    if len(y_true) == 0 or len(y_true) != len(y_prob):
        raise ValueError("Invalid evaluation data.")

    if not np.isfinite(y_prob).all():
        raise ValueError("Probabilities contain invalid values.")

    if not np.isin(y_true, [0, 1]).all():
        raise ValueError("Target must contain only 0 and 1.")

    if not 0 <= threshold <= 1:
        raise ValueError("Threshold must be between 0 and 1.")

    if len(np.unique(y_true)) != 2:
        raise ValueError("Evaluation requires both classes.")

    y_pred = (y_prob >= threshold).astype(int)

    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()

    metrics = {
        "threshold": float(threshold),
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "precision": float(precision_score(y_true, y_pred, zero_division=0)),
        "recall": float(recall_score(y_true, y_pred, zero_division=0)),
        "f1_score": float(f1_score(y_true, y_pred, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_true, y_prob)),
        "pr_auc": float(average_precision_score(y_true, y_prob)),
        "true_negatives": int(tn),
        "false_positives": int(fp),
        "false_negatives": int(fn),
        "true_positives": int(tp),
    }

    return metrics


def print_evaluation_report(y_true, y_prob, threshold=0.5):

    y_pred = (np.asarray(y_prob) >= threshold).astype(int)

    print("CLASSIFICATION REPORT")

    print(classification_report(y_true, y_pred, zero_division=0))

    print("CONFUSION MATRIX")

    print(confusion_matrix(y_true, y_pred))

    metrics = evaluate_model(y_true, y_prob, threshold)

    print("\nMETRICS")

    for name, value in metrics.items():
        print(f"{name}: {value}")

    return metrics
