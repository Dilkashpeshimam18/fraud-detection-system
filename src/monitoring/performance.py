"""Live model performance from late-arriving ground-truth labels.

API predictions have no verified outcome when they are made. Labels are added
later (``PUT /api/v1/monitoring/labels/{prediction_id}``) from a trusted
source such as chargebacks or analyst confirmation. Metrics are computed only
over labelled predictions, only once enough labels exist, and are never mixed
with the historical held-out test results, which are reported separately and
verbatim.
"""

import json
import logging
import math
from datetime import datetime
from pathlib import Path

import numpy as np
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sqlalchemy.orm import Session

from src.config.monitoring_config import PROJECT_ROOT, MonitoringSettings
from src.database import repository
from src.monitoring.reports import (
    ClassificationMetrics,
    ConfusionMatrix,
    HoldoutResults,
    PerformanceReport,
    TimeWindow,
)

logger = logging.getLogger(__name__)


def _finite(value: float) -> float | None:
    return None if value is None or math.isnan(value) else round(float(value), 6)


def compute_classification_metrics(
    y_true: list[int], y_pred: list[int], y_score: list[float]
) -> tuple[ClassificationMetrics, list[str]]:
    """Classification metrics plus warnings for metrics that are undefined.

    Undefined values (e.g. precision with no positive predictions, ROC-AUC with
    a single label class) are returned as ``None`` rather than a misleading 0.
    """
    y_true_a = np.asarray(y_true, dtype=int)
    y_pred_a = np.asarray(y_pred, dtype=int)
    y_score_a = np.asarray(y_score, dtype=float)
    warnings: list[str] = []

    tn, fp, fn, tp = confusion_matrix(y_true_a, y_pred_a, labels=[0, 1]).ravel()
    precision = precision_score(y_true_a, y_pred_a, zero_division=np.nan)
    recall = recall_score(y_true_a, y_pred_a, zero_division=np.nan)
    f1 = f1_score(y_true_a, y_pred_a, zero_division=np.nan)
    if tp + fp == 0:
        warnings.append("Precision is undefined: no labelled prediction was classified FRAUD.")
    if tp + fn == 0:
        warnings.append("Recall is undefined: no labelled transaction is confirmed fraud.")

    if np.unique(y_true_a).size < 2:
        roc_auc = pr_auc = None
        warnings.append("ROC-AUC and PR-AUC need both fraud and legitimate labels.")
    else:
        roc_auc = roc_auc_score(y_true_a, y_score_a)
        pr_auc = average_precision_score(y_true_a, y_score_a)

    return (
        ClassificationMetrics(
            sample_size=int(y_true_a.size),
            positive_labels=int(y_true_a.sum()),
            precision=_finite(precision),
            recall=_finite(recall),
            f1_score=_finite(f1),
            roc_auc=_finite(roc_auc) if roc_auc is not None else None,
            pr_auc=_finite(pr_auc) if pr_auc is not None else None,
            confusion_matrix=ConfusionMatrix(
                true_negatives=int(tn),
                false_positives=int(fp),
                false_negatives=int(fn),
                true_positives=int(tp),
            ),
        ),
        warnings,
    )


def load_holdout_results(path: Path) -> HoldoutResults | None:
    """Read the offline held-out results file (read-only); ``None`` if absent/invalid."""
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return None
    metrics = {k: v for k, v in data.items() if isinstance(v, (int, float, str))}
    try:
        source = str(path.relative_to(PROJECT_ROOT).as_posix())
    except ValueError:
        source = path.name
    return HoldoutResults(source=source, metrics=metrics)


def evaluate_performance(
    db: Session,
    start: datetime,
    end: datetime,
    settings: MonitoringSettings,
    label: str | None = None,
) -> PerformanceReport:
    """Live performance over labelled predictions made in [start, end)."""
    total = repository.count_predictions(db, start, end)
    rows = repository.labeled_predictions(db, start, end, settings.max_monitoring_rows)
    labelled = len(rows)
    warnings: list[str] = []

    if labelled == 0:
        status, live = "no_ground_truth", None
        warnings.append(
            "No ground-truth labels for this window. Live precision/recall cannot be "
            "computed; predictions are not assumed to be correct."
        )
    elif labelled < settings.performance_min_labels:
        status, live = "insufficient_labels", None
        warnings.append(
            f"Only {labelled} labelled predictions; at least "
            f"{settings.performance_min_labels} are required before reporting live metrics."
        )
    else:
        status = "available"
        scores, predictions, labels = zip(*rows, strict=True)
        live, metric_warnings = compute_classification_metrics(
            list(labels), list(predictions), list(scores)
        )
        warnings.extend(metric_warnings)
        if total and labelled < total:
            warnings.append(
                "Metrics cover only labelled predictions; if labels are not a random "
                "sample (e.g. only alerts get reviewed) the metrics may be biased."
            )

    report = PerformanceReport(
        window=TimeWindow(label=label or f"{start.isoformat()}/{end.isoformat()}", start=start, end=end),
        status=status,
        total_predictions=total,
        labeled_predictions=labelled,
        label_coverage=round(labelled / total, 6) if total else None,
        min_labels_required=settings.performance_min_labels,
        live_metrics=live,
        warnings=warnings,
        historical_holdout=load_holdout_results(settings.holdout_results_path),
    )
    logger.info(
        "Performance evaluated",
        extra={"status": status, "labelled": labelled, "predictions": total},
    )
    return report
