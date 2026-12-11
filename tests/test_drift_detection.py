"""Feature drift, prediction drift and their statistics, on deterministic synthetic data."""

import math

import numpy as np
import pandas as pd
import pytest

from src.monitoring.drift_detector import DriftInputError, DriftThresholds, detect_data_drift
from src.monitoring.drift_metrics import (
    ks_test,
    psi,
    psi_from_edges,
    psi_severity,
    two_proportion_z_test,
)
from src.monitoring.prediction_drift import PredictionDriftThresholds, detect_prediction_drift
from src.monitoring.reference_data import MONITORED_FEATURES, transactions_to_features


def synthetic_features(n: int, seed: int, shift: dict[str, float] | None = None) -> pd.DataFrame:
    """Standard-normal features (Log_Amount ~ N(3, 1)), optionally mean-shifted."""
    rng = np.random.default_rng(seed)
    df = pd.DataFrame(rng.normal(0, 1, size=(n, len(MONITORED_FEATURES))), columns=MONITORED_FEATURES)
    df["Log_Amount"] += 3
    for feature, delta in (shift or {}).items():
        df[feature] += delta
    return df


@pytest.fixture(scope="module")
def reference() -> pd.DataFrame:
    return synthetic_features(5000, seed=1)


# ------------------------------- PSI / KS ----------------------------------


def test_psi_matches_hand_calculation():
    reference = [0.1] * 50 + [0.6] * 50
    current = [0.1] * 25 + [0.6] * 75
    expected = (0.25 - 0.5) * math.log(0.25 / 0.5) + (0.75 - 0.5) * math.log(0.75 / 0.5)

    assert psi_from_edges(reference, current, [0.0, 0.5, 1.0]) == pytest.approx(expected)


def test_psi_identical_samples_is_zero():
    values = np.random.default_rng(0).normal(size=2000)

    assert psi(values, values) == pytest.approx(0.0, abs=1e-12)


def test_psi_grows_with_shift():
    rng = np.random.default_rng(0)
    reference = rng.normal(size=5000)
    small = psi(reference, rng.normal(0.1, 1, 5000))
    large = psi(reference, rng.normal(1.0, 1, 5000))

    assert small < 0.1
    assert large > 0.2
    assert psi_severity(small, 0.2) == "none"
    assert psi_severity(0.15, 0.2) == "moderate"
    assert psi_severity(large, 0.2) == "significant"


def test_psi_constant_and_discrete_features():
    assert psi([0.0] * 100, [0.0] * 100) == pytest.approx(0.0)
    # A constant reference compared with different values: everything is "unseen".
    assert psi([0.0] * 100, [5.0] * 100) > 1


def test_psi_ignores_missing_and_infinite_values():
    reference = np.r_[np.random.default_rng(0).normal(size=1000), [np.nan, np.inf]]
    current = np.r_[reference[:1000], [np.nan, -np.inf]]

    assert psi(reference, current) == pytest.approx(0.0, abs=1e-12)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"reference": [], "current": [1.0]},
        {"reference": [1.0], "current": [np.nan]},
        {"reference": [1.0, 2.0], "current": [1.0], "bins": 1},
    ],
)
def test_psi_invalid_input(kwargs):
    with pytest.raises(ValueError):
        psi(**kwargs)


def test_ks_test_distinguishes_distributions():
    rng = np.random.default_rng(0)
    reference = rng.normal(size=2000)

    _, same_p = ks_test(reference, rng.normal(size=2000))
    _, shifted_p = ks_test(reference, rng.normal(0.5, 1, 2000))

    assert same_p > 0.05
    assert shifted_p < 1e-6


def test_two_proportion_z_test():
    assert two_proportion_z_test(10, 100, 10, 100) == (0.0, 1.0)
    assert two_proportion_z_test(0, 100, 0, 50) == (0.0, 1.0)  # no variance
    z, p = two_proportion_z_test(10, 100, 30, 100)
    assert z > 0
    assert p < 0.001
    with pytest.raises(ValueError):
        two_proportion_z_test(0, 0, 1, 10)


# ----------------------------- Feature drift --------------------------------


def test_no_drift_case(reference):
    report = detect_data_drift(reference, synthetic_features(2000, seed=2))

    assert report.status == "no_drift"
    assert report.dataset_drift is False
    assert report.drifted_features == []
    assert report.evaluated_features == len(MONITORED_FEATURES)
    assert all(f.psi_severity == "none" for f in report.features)


def test_drift_detected_case(reference):
    shift = {feature: 1.5 for feature in MONITORED_FEATURES}

    report = detect_data_drift(reference, synthetic_features(2000, seed=2, shift=shift))

    assert report.status == "drift_detected"
    assert report.dataset_drift is True
    assert report.drift_share == 1.0
    v1 = next(f for f in report.features if f.feature == "V1")
    assert v1.drift_detected is True
    assert v1.psi_severity == "significant"
    assert v1.ks_pvalue < 0.05
    assert v1.current_mean == pytest.approx(1.5, abs=0.1)


def test_partial_drift_respects_share_threshold(reference):
    shifted = ["V1", "V2", "V3", "V4", "V5"]
    current = synthetic_features(2000, seed=2, shift=dict.fromkeys(shifted, 2.0))

    default = detect_data_drift(reference, current)
    strict = detect_data_drift(reference, current, DriftThresholds(drift_share_threshold=0.1))

    assert sorted(default.drifted_features) == sorted(shifted)
    assert default.drift_share == pytest.approx(5 / 30, abs=1e-6)
    assert default.status == "no_drift"  # 5/30 < 0.5
    assert strict.status == "drift_detected"
    assert strict.thresholds["drift_share_threshold"] == 0.1


def test_psi_threshold_is_configurable(reference):
    current = synthetic_features(2000, seed=2, shift={"V1": 0.4})

    lenient = detect_data_drift(reference, current, DriftThresholds(psi_threshold=5.0))
    sensitive = detect_data_drift(reference, current, DriftThresholds(psi_threshold=0.05))

    assert "V1" not in lenient.drifted_features
    assert "V1" in sensitive.drifted_features


def test_constant_feature(reference):
    current = synthetic_features(500, seed=3)
    current["V7"] = 0.0
    constant_reference = reference.copy()
    constant_reference["V8"] = 2.0
    current["V8"] = 2.0

    report = detect_data_drift(constant_reference, current)
    v7 = next(f for f in report.features if f.feature == "V7")
    v8 = next(f for f in report.features if f.feature == "V8")

    assert v7.constant_in_current is True
    assert v7.drift_detected is True  # point mass vs N(0,1)
    assert v8.constant_in_reference and v8.constant_in_current
    assert v8.drift_detected is False
    assert v8.psi == 0.0


def test_missing_values(reference):
    current = synthetic_features(1000, seed=4)
    current.loc[:299, "V3"] = np.nan  # 30% missing, still enough data
    current["V4"] = np.nan  # entirely missing

    report = detect_data_drift(reference, current)
    v3 = next(f for f in report.features if f.feature == "V3")
    v4 = next(f for f in report.features if f.feature == "V4")

    assert v3.current_missing_share == pytest.approx(0.3)
    assert v3.current_samples == 700
    assert v3.status == "no_drift"
    assert v4.status == "insufficient_data"
    assert v4.drift_detected is None
    assert v4.current_missing_share == 1.0
    assert report.evaluated_features == len(MONITORED_FEATURES) - 1


def test_insufficient_data(reference):
    report = detect_data_drift(reference, synthetic_features(20, seed=5))

    assert report.status == "insufficient_data"
    assert report.dataset_drift is None
    assert report.features == []
    assert any("20 current rows" in note for note in report.notes)


def test_min_samples_configurable(reference):
    report = detect_data_drift(
        reference, synthetic_features(20, seed=5), DriftThresholds(min_samples=10)
    )

    assert report.status in {"no_drift", "drift_detected"}


def test_report_notes_do_not_interpret_pca_components(reference):
    report = detect_data_drift(reference, synthetic_features(500, seed=6))

    assert any("anonymised PCA" in note for note in report.notes)


@pytest.mark.parametrize(
    "current, message",
    [
        (pd.DataFrame({"V1": [1.0]}), "missing features"),
        ("not a dataframe", "must be a pandas DataFrame"),
    ],
)
def test_invalid_input_data(reference, current, message):
    with pytest.raises(DriftInputError, match=message):
        detect_data_drift(reference, current)


def test_non_numeric_input_rejected(reference):
    current = synthetic_features(200, seed=7)
    current["V2"] = "abc"

    with pytest.raises(DriftInputError, match="non-numeric"):
        detect_data_drift(reference, current)


def test_empty_reference_rejected():
    with pytest.raises(DriftInputError, match="empty"):
        detect_data_drift(synthetic_features(0, seed=1), synthetic_features(200, seed=2))


def test_transactions_to_features_uses_training_transformations():
    payloads = [{"Time": 7200.0, "Amount": math.e - 1, **{f"V{i}": 0.5 for i in range(1, 29)}}]

    features = transactions_to_features(payloads)

    assert list(features.columns) == MONITORED_FEATURES
    assert features.loc[0, "Time_Hours"] == pytest.approx(2.0)
    assert features.loc[0, "Log_Amount"] == pytest.approx(1.0)
    assert transactions_to_features([]).empty


# ---------------------------- Prediction drift -------------------------------


def predictions(n: int, fraud_rate: float, seed: int, fraud_low: float = 0.6) -> list[tuple[float, int]]:
    """Synthetic (probability, prediction) pairs at a given fraud rate."""
    rng = np.random.default_rng(seed)
    is_fraud = rng.random(n) < fraud_rate
    probabilities = np.where(is_fraud, rng.uniform(fraud_low, 1.0, n), rng.uniform(0, 0.05, n))
    return [(float(p), int(f)) for p, f in zip(probabilities, is_fraud, strict=True)]


def test_stable_prediction_distribution():
    report = detect_prediction_drift(predictions(2000, 0.02, 1), predictions(1000, 0.02, 2))

    assert report.status == "stable"
    assert report.drift_detected is False
    assert report.fraud_rate_pvalue > 0.05
    assert report.probability_psi < 0.2
    assert report.current_fraud_pct + report.current_legitimate_pct == pytest.approx(100)


def test_shifted_prediction_distribution():
    report = detect_prediction_drift(predictions(2000, 0.02, 1), predictions(1000, 0.25, 2))

    assert report.status == "drift_detected"
    assert report.drift_detected is True
    assert report.fraud_pct_change_pp > 15
    assert report.fraud_rate_pvalue < 0.05
    assert report.probability_psi >= 0.2
    assert len(report.reasons) == 2
    assert "does not by itself confirm" in report.interpretation


def test_probability_shift_without_rate_change():
    baseline = predictions(2000, 0.05, 1, fraud_low=0.9)
    current = [(min(p + 0.3, 0.34), c) if c == 0 else (p, c) for p, c in predictions(2000, 0.05, 2, 0.9)]

    report = detect_prediction_drift(baseline, current)

    assert report.fraud_rate_pvalue > 0.05
    assert report.drift_detected is True
    assert any("PSI" in reason for reason in report.reasons)


def test_empty_historical_baseline():
    report = detect_prediction_drift([], predictions(500, 0.02, 2))

    assert report.status == "insufficient_data"
    assert report.drift_detected is None
    assert report.baseline_count == 0
    assert report.baseline_fraud_pct is None
    assert report.current_fraud_pct is not None
    assert any("Baseline has 0" in r for r in report.reasons)


def test_prediction_drift_thresholds_configurable():
    baseline, current = predictions(2000, 0.02, 1), predictions(1000, 0.04, 2)
    strict = detect_prediction_drift(
        baseline, current, PredictionDriftThresholds(alpha=0.5, psi_threshold=10)
    )
    lenient = detect_prediction_drift(
        baseline, current, PredictionDriftThresholds(alpha=1e-12, psi_threshold=10)
    )

    assert strict.drift_detected is True
    assert lenient.drift_detected is False


def test_distribution_shares_sum_to_one():
    report = detect_prediction_drift(predictions(300, 0.1, 1), predictions(300, 0.1, 2))

    assert sum(b.baseline_share for b in report.distribution) == pytest.approx(1)
    assert sum(b.current_share for b in report.distribution) == pytest.approx(1)
