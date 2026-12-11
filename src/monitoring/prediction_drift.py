"""Prediction drift: recent model outputs vs a historical baseline window.

This module looks only at model outputs (decisions and fraud probabilities).
It is separate from feature drift (inputs, see ``drift_detector``) and from
performance (needs ground truth, see ``performance``). Prediction drift is a
signal to investigate, not confirmation of degradation.

Rule: drift is flagged when the fraud-prediction rate differs significantly
(pooled two-proportion z-test, p < ``alpha``) or the probability distribution
shifts materially (PSI over fixed probability bins >= ``psi_threshold``).
"""

from collections.abc import Sequence
from dataclasses import asdict, dataclass

import numpy as np

from src.config.monitoring_config import MonitoringSettings
from src.monitoring.drift_metrics import ks_test, psi_from_edges, two_proportion_z_test
from src.monitoring.reports import DistributionComparison, PredictionDriftReport, TimeWindow

# Fixed edges: fraud probabilities cluster near 0, so the low end is finer.
PROBABILITY_EDGES: tuple[float, ...] = (0.0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0)


@dataclass(frozen=True)
class PredictionDriftThresholds:
    """Configurable thresholds for prediction drift."""

    psi_threshold: float = 0.2
    alpha: float = 0.05
    min_samples: int = 50

    @classmethod
    def from_settings(cls, settings: MonitoringSettings) -> "PredictionDriftThresholds":
        return cls(
            psi_threshold=settings.prediction_drift_psi_threshold,
            alpha=settings.prediction_drift_alpha,
            min_samples=settings.prediction_drift_min_samples,
        )


def _pct(part: int, total: int) -> float | None:
    return round(100 * part / total, 4) if total else None


def _shares(probabilities: np.ndarray) -> list[float | None]:
    if probabilities.size == 0:
        return [None] * (len(PROBABILITY_EDGES) - 1)
    cuts = np.asarray(PROBABILITY_EDGES[1:-1])
    counts = np.bincount(
        np.searchsorted(cuts, probabilities, side="right"), minlength=len(PROBABILITY_EDGES) - 1
    )
    return [round(float(c / probabilities.size), 6) for c in counts]


def detect_prediction_drift(
    baseline: Sequence[tuple[float, int]],
    current: Sequence[tuple[float, int]],
    thresholds: PredictionDriftThresholds | None = None,
    baseline_window: TimeWindow | None = None,
    current_window: TimeWindow | None = None,
) -> PredictionDriftReport:
    """Compare ``(fraud_probability, prediction)`` pairs of two windows."""
    t = thresholds or PredictionDriftThresholds()
    base_prob = np.array([p for p, _ in baseline], dtype=float)
    base_pred = np.array([c for _, c in baseline], dtype=int)
    cur_prob = np.array([p for p, _ in current], dtype=float)
    cur_pred = np.array([c for _, c in current], dtype=int)

    n_base, n_cur = base_prob.size, cur_prob.size
    fraud_base, fraud_cur = int(base_pred.sum()), int(cur_pred.sum())
    base_pct, cur_pct = _pct(fraud_base, n_base), _pct(fraud_cur, n_cur)

    distribution = [
        DistributionComparison(lower=lo, upper=hi, baseline_share=b, current_share=c)
        for lo, hi, b, c in zip(
            PROBABILITY_EDGES[:-1],
            PROBABILITY_EDGES[1:],
            _shares(base_prob),
            _shares(cur_prob),
            strict=True,
        )
    ]

    report = {
        "baseline_window": baseline_window,
        "current_window": current_window,
        "baseline_count": n_base,
        "current_count": n_cur,
        "baseline_fraud_pct": base_pct,
        "current_fraud_pct": cur_pct,
        "baseline_legitimate_pct": None if base_pct is None else round(100 - base_pct, 4),
        "current_legitimate_pct": None if cur_pct is None else round(100 - cur_pct, 4),
        "fraud_pct_change_pp": (
            None if base_pct is None or cur_pct is None else round(cur_pct - base_pct, 4)
        ),
        "baseline_mean_probability": float(base_prob.mean()) if n_base else None,
        "current_mean_probability": float(cur_prob.mean()) if n_cur else None,
        "distribution": distribution,
        "thresholds": asdict(t),
    }

    if n_base < t.min_samples or n_cur < t.min_samples:
        reasons = []
        if n_base < t.min_samples:
            reasons.append(f"Baseline has {n_base} predictions; {t.min_samples} required.")
        if n_cur < t.min_samples:
            reasons.append(f"Current window has {n_cur} predictions; {t.min_samples} required.")
        return PredictionDriftReport(
            status="insufficient_data",
            drift_detected=None,
            fraud_rate_z=None,
            fraud_rate_pvalue=None,
            probability_psi=None,
            probability_ks_statistic=None,
            probability_ks_pvalue=None,
            reasons=reasons,
            **report,
        )

    z, p_value = two_proportion_z_test(fraud_base, n_base, fraud_cur, n_cur)
    psi_value = psi_from_edges(base_prob, cur_prob, PROBABILITY_EDGES)
    ks_statistic, ks_pvalue = ks_test(base_prob, cur_prob)

    reasons = []
    if p_value < t.alpha:
        reasons.append(
            f"Fraud prediction rate changed from {base_pct}% to {cur_pct}% "
            f"(two-proportion z-test p={p_value:.3g} < {t.alpha})."
        )
    if psi_value >= t.psi_threshold:
        reasons.append(
            f"Fraud probability distribution shifted (PSI={psi_value:.3f} >= {t.psi_threshold})."
        )
    drifted = bool(reasons)

    return PredictionDriftReport(
        status="drift_detected" if drifted else "stable",
        drift_detected=drifted,
        fraud_rate_z=round(z, 6),
        fraud_rate_pvalue=p_value,
        probability_psi=round(psi_value, 6),
        probability_ks_statistic=round(ks_statistic, 6),
        probability_ks_pvalue=ks_pvalue,
        reasons=reasons or ["No significant change in prediction rate or probability distribution."],
        **report,
    )
