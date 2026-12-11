"""Prediction summary aggregation and time windows.

Rows are seeded in 2001 inside the rolled-back test session, so windows never
overlap development data and results are exact.
"""

from datetime import UTC, datetime, timedelta

import pytest

from src.monitoring.prediction_monitoring import summarize_predictions
from src.monitoring.windows import parse_window, window_bounds
from tests.conftest import seed_prediction

DAY = datetime(2001, 1, 1, tzinfo=UTC)


@pytest.fixture
def seeded(db_session):
    for hour, probability in [(1, 0.01), (2, 0.02), (3, 0.15), (5, 0.9), (6, 1.0)]:
        seed_prediction(db_session, DAY + timedelta(hours=hour), probability)
    seed_prediction(db_session, DAY + timedelta(days=2), 0.5, model_version="2")  # outside
    return db_session


def test_aggregation_and_fraud_percentages(seeded):
    summary = summarize_predictions(seeded, DAY, DAY + timedelta(days=1), label="24h")

    assert summary.total_predictions == 5
    assert summary.fraud_count == 2
    assert summary.legitimate_count == 3
    assert summary.fraud_pct == 40.0
    assert summary.legitimate_pct == 60.0
    assert summary.average_fraud_probability == pytest.approx((0.01 + 0.02 + 0.15 + 0.9 + 1.0) / 5)
    assert summary.min_fraud_probability == 0.01
    assert summary.max_fraud_probability == 1.0
    assert summary.window.label == "24h"


def test_probability_distribution(seeded):
    summary = summarize_predictions(seeded, DAY, DAY + timedelta(days=1))
    counts = {(b.lower, b.upper): b.count for b in summary.probability_distribution}

    assert counts[(0.0, 0.1)] == 2
    assert counts[(0.1, 0.2)] == 1
    assert counts[(0.9, 1.0)] == 2  # 0.9 and exactly 1.0
    assert sum(counts.values()) == 5
    assert sum(b.share for b in summary.probability_distribution) == pytest.approx(1)


def test_model_threshold_and_version_breakdown(seeded):
    summary = summarize_predictions(seeded, DAY, DAY + timedelta(days=3))

    versions = {(m.model_version, m.threshold): (m.total, m.fraud) for m in summary.models}
    assert versions == {("test", 0.345): (5, 2), ("2", 0.345): (1, 1)}
    assert all(m.model_name == "stub-model" for m in summary.models)


def test_time_window_filtering(seeded):
    first_hours = summarize_predictions(seeded, DAY, DAY + timedelta(hours=4))
    later = summarize_predictions(seeded, DAY + timedelta(days=1), DAY + timedelta(days=3))

    assert first_hours.total_predictions == 3
    assert first_hours.fraud_count == 0
    assert later.total_predictions == 1
    assert later.models[0].model_version == "2"


def test_window_end_is_exclusive(seeded):
    summary = summarize_predictions(seeded, DAY, DAY + timedelta(hours=5))

    assert summary.total_predictions == 3  # the 05:00 prediction is excluded


def test_timeline_unit_depends_on_window(seeded):
    hourly = summarize_predictions(seeded, DAY, DAY + timedelta(days=1))
    daily = summarize_predictions(seeded, DAY, DAY + timedelta(days=7))

    assert hourly.timeline_unit == "hour"
    assert [p.total for p in hourly.timeline] == [1, 1, 1, 1, 1]
    assert daily.timeline_unit == "day"
    assert [(p.total, p.fraud) for p in daily.timeline] == [(5, 2), (1, 1)]
    assert daily.timeline[0].fraud_pct == 40.0


def test_empty_dataset(db_session):
    start = datetime(1990, 1, 1, tzinfo=UTC)

    summary = summarize_predictions(db_session, start, start + timedelta(days=1))

    assert summary.total_predictions == 0
    assert summary.fraud_pct is None
    assert summary.average_fraud_probability is None
    assert summary.models == []
    assert summary.timeline == []
    assert all(b.count == 0 and b.share is None for b in summary.probability_distribution)


@pytest.mark.parametrize(
    "text, expected",
    [("30m", timedelta(minutes=30)), ("1h", timedelta(hours=1)), ("7d", timedelta(days=7))],
)
def test_parse_window(text, expected):
    assert parse_window(text) == expected


@pytest.mark.parametrize("text", ["", "24", "h", "1w", "-1h", "0m", "366d", "1.5h"])
def test_parse_window_rejects_invalid(text):
    with pytest.raises(ValueError):
        parse_window(text)


def test_window_bounds():
    end = datetime(2001, 1, 2, tzinfo=UTC)

    assert window_bounds("24h", end) == (datetime(2001, 1, 1, tzinfo=UTC), end)
