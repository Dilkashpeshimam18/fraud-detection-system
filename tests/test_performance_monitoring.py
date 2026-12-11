"""Live performance monitoring with (and without) ground-truth labels."""

import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from src.config.monitoring_config import get_monitoring_settings
from src.database.models import PredictionLabel
from src.monitoring.performance import compute_classification_metrics, evaluate_performance
from tests.conftest import seed_prediction

DAY = datetime(2001, 2, 1, tzinfo=UTC)
WINDOW = (DAY, DAY + timedelta(days=1))


def _label(db, prediction, actual: int) -> None:
    db.add(
        PredictionLabel(
            prediction_id=prediction.id,
            actual_label=actual,
            label_source="test",
            labeled_at=DAY + timedelta(days=10),
        )
    )
    db.flush()


@pytest.fixture
def settings():
    return replace(get_monitoring_settings(), performance_min_labels=4)


def test_classification_metrics_match_hand_calculation():
    metrics, warnings = compute_classification_metrics(
        [1, 1, 0, 0], [1, 0, 0, 1], [0.9, 0.4, 0.2, 0.6]
    )

    assert metrics.precision == 0.5
    assert metrics.recall == 0.5
    assert metrics.f1_score == 0.5
    assert metrics.roc_auc == 0.75  # 3 of 4 positive/negative pairs ranked correctly
    assert metrics.pr_auc is not None
    cm = metrics.confusion_matrix
    assert (cm.true_negatives, cm.false_positives, cm.false_negatives, cm.true_positives) == (
        1,
        1,
        1,
        1,
    )
    assert warnings == []


def test_undefined_metrics_are_none_not_zero():
    metrics, warnings = compute_classification_metrics([0, 0, 0], [0, 0, 0], [0.1, 0.2, 0.3])

    assert metrics.precision is None
    assert metrics.recall is None
    assert metrics.roc_auc is None
    assert metrics.pr_auc is None
    assert len(warnings) == 3


def test_no_ground_truth(db_session, settings):
    for hour in range(3):
        seed_prediction(db_session, DAY + timedelta(hours=hour), 0.9)

    report = evaluate_performance(db_session, *WINDOW, settings)

    assert report.status == "no_ground_truth"
    assert report.total_predictions == 3
    assert report.labeled_predictions == 0
    assert report.label_coverage == 0
    assert report.live_metrics is None
    assert "not assumed to be correct" in report.warnings[0]


def test_insufficient_labels(db_session, settings):
    predictions = [seed_prediction(db_session, DAY + timedelta(hours=h), 0.9) for h in range(5)]
    for p in predictions[:2]:
        _label(db_session, p, 1)

    report = evaluate_performance(db_session, *WINDOW, settings)

    assert report.status == "insufficient_labels"
    assert report.labeled_predictions == 2
    assert report.label_coverage == 0.4
    assert report.live_metrics is None


def test_metrics_from_labels(db_session, settings):
    cases = [(0.9, 1), (0.8, 1), (0.7, 0), (0.1, 1), (0.05, 0), (0.02, 0)]
    for hour, (probability, actual) in enumerate(cases):
        _label(db_session, seed_prediction(db_session, DAY + timedelta(hours=hour), probability), actual)
    seed_prediction(db_session, DAY + timedelta(hours=10), 0.01)  # unlabelled
    seed_prediction(db_session, DAY + timedelta(days=5), 0.9)  # outside window

    report = evaluate_performance(db_session, *WINDOW, settings)

    assert report.status == "available"
    assert report.total_predictions == 7
    assert report.labeled_predictions == 6
    live = report.live_metrics
    cm = live.confusion_matrix
    # Predicted fraud (p >= 0.345): 0.9, 0.8, 0.7 -> TP=2, FP=1; missed fraud at 0.1 -> FN=1.
    assert (cm.true_positives, cm.false_positives, cm.false_negatives, cm.true_negatives) == (
        2,
        1,
        1,
        2,
    )
    assert live.precision == pytest.approx(2 / 3, abs=1e-6)
    assert live.recall == pytest.approx(2 / 3, abs=1e-6)
    assert live.sample_size == 6
    assert any("only labelled predictions" in w for w in report.warnings)


def test_historical_holdout_reported_separately_and_unchanged(db_session, settings):
    report = evaluate_performance(db_session, *WINDOW, settings)

    on_disk = json.loads(settings.holdout_results_path.read_text())
    assert report.historical_holdout is not None
    assert report.historical_holdout.metrics["recall"] == on_disk["recall"]
    assert report.historical_holdout.metrics["precision"] == on_disk["precision"]
    assert report.historical_holdout.metrics["threshold"] == 0.345
    assert "Not a live production measurement" in report.historical_holdout.note
    assert report.live_metrics is None


def test_missing_holdout_file(db_session, settings, tmp_path):
    report = evaluate_performance(
        db_session, *WINDOW, replace(settings, holdout_results_path=tmp_path / "none.json")
    )

    assert report.historical_holdout is None
