"""Feature-level data drift detection: reference (training) vs current (production).

Decision rule per feature: a feature is flagged as drifted only when the
difference is both statistically significant (KS p-value < ``ks_alpha``) and
material in size (PSI >= ``psi_threshold``). Using both avoids two known
failure modes: with large samples KS flags negligible differences, and with
small samples PSI is noisy.

The dataset is flagged as drifted when the share of evaluated features that
drifted is at least ``drift_share_threshold``.

V1-V28 are anonymised PCA components, so drift is reported statistically
(distribution shift, PSI, KS, mean/std) without attaching business meaning.
"""

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd

from src.config.monitoring_config import MonitoringSettings
from src.monitoring.drift_metrics import ks_test, psi, psi_severity
from src.monitoring.reference_data import MONITORED_FEATURES
from src.monitoring.reports import DataDriftReport, FeatureDrift, TimeWindow

METHOD = (
    "Per feature: two-sample Kolmogorov-Smirnov test and Population Stability Index "
    "(reference-quantile bins). Drift = KS p-value < ks_alpha AND PSI >= psi_threshold. "
    "Dataset drift = share of drifted features >= drift_share_threshold."
)

ANONYMISED_NOTE = (
    "V1-V28 are anonymised PCA components; results describe statistical distribution "
    "changes only and do not imply any specific business cause."
)
TIME_NOTE = (
    "Time_Hours is derived from 'Time', which in the reference data counts seconds since "
    "the first transaction in the dataset. Production values depend on how clients set "
    "'Time', so drift in this feature may reflect that convention rather than behaviour."
)


@dataclass(frozen=True)
class DriftThresholds:
    """Configurable thresholds for feature drift detection."""

    psi_threshold: float = 0.2
    psi_bins: int = 10
    ks_alpha: float = 0.05
    drift_share_threshold: float = 0.5
    min_samples: int = 100

    @classmethod
    def from_settings(cls, settings: MonitoringSettings) -> "DriftThresholds":
        return cls(
            psi_threshold=settings.drift_psi_threshold,
            psi_bins=settings.drift_psi_bins,
            ks_alpha=settings.drift_ks_alpha,
            drift_share_threshold=settings.drift_share_threshold,
            min_samples=settings.drift_min_samples,
        )


class DriftInputError(ValueError):
    """Raised when reference or current data is unusable for drift detection."""


def _numeric_frame(df: pd.DataFrame, features: list[str], name: str) -> pd.DataFrame:
    if not isinstance(df, pd.DataFrame):
        raise DriftInputError(f"{name} data must be a pandas DataFrame.")
    missing = [f for f in features if f not in df.columns]
    if missing:
        raise DriftInputError(f"{name} data is missing features: {missing}")
    selected = df[features]
    bad = [
        f
        for f in features
        if not (pd.api.types.is_numeric_dtype(selected[f]) or selected[f].isna().all())
    ]
    if bad:
        raise DriftInputError(f"{name} data has non-numeric features: {bad}")
    return selected.astype(float).replace([np.inf, -np.inf], np.nan)


def _stat(values: np.ndarray, fn) -> float | None:
    return float(fn(values)) if values.size else None


def _feature_drift(
    feature: str, reference: np.ndarray, current_raw: np.ndarray, t: DriftThresholds
) -> FeatureDrift:
    current = current_raw[~np.isnan(current_raw)]
    missing_share = float(1 - current.size / current_raw.size) if current_raw.size else 1.0
    base = {
        "feature": feature,
        "current_samples": int(current.size),
        "current_missing_share": round(missing_share, 6),
        "reference_mean": _stat(reference, np.mean),
        "reference_std": _stat(reference, np.std),
        "current_mean": _stat(current, np.mean),
        "current_std": _stat(current, np.std),
        "constant_in_reference": bool(np.unique(reference).size == 1),
        "constant_in_current": bool(current.size > 0 and np.unique(current).size == 1),
    }
    if current.size < t.min_samples:
        return FeatureDrift(status="insufficient_data", drift_detected=None, **base)

    psi_value = psi(reference, current, bins=t.psi_bins)
    ks_statistic, ks_pvalue = ks_test(reference, current)
    drifted = bool(ks_pvalue < t.ks_alpha and psi_value >= t.psi_threshold)
    return FeatureDrift(
        status="drift" if drifted else "no_drift",
        drift_detected=drifted,
        psi=round(psi_value, 6),
        psi_severity=psi_severity(psi_value, t.psi_threshold),
        ks_statistic=round(ks_statistic, 6),
        ks_pvalue=ks_pvalue,
        **base,
    )


def detect_data_drift(
    reference: pd.DataFrame,
    current: pd.DataFrame,
    thresholds: DriftThresholds | None = None,
    features: list[str] | None = None,
    window: TimeWindow | None = None,
) -> DataDriftReport:
    """Compare ``current`` feature distributions with ``reference``.

    Handles missing values (dropped per feature and reported as a share),
    constant features (compared categorically) and insufficient data
    (features or the whole dataset marked ``insufficient_data``).

    Raises:
        DriftInputError: if inputs are not DataFrames, lack features, contain
            non-numeric values, or the reference has no usable values.
    """
    t = thresholds or DriftThresholds()
    features = features or MONITORED_FEATURES
    reference_df = _numeric_frame(reference, features, "Reference")
    current_df = _numeric_frame(current, features, "Current")
    if len(reference_df) == 0:
        raise DriftInputError("Reference data is empty.")

    notes = [ANONYMISED_NOTE]
    if "Time_Hours" in features:
        notes.append(TIME_NOTE)
    common = {
        "window": window,
        "reference_rows": len(reference_df),
        "current_rows": len(current_df),
        "method": METHOD,
        "thresholds": asdict(t),
    }

    if len(current_df) < t.min_samples:
        notes.append(
            f"Only {len(current_df)} current rows; at least {t.min_samples} are required."
        )
        return DataDriftReport(
            status="insufficient_data",
            dataset_drift=None,
            evaluated_features=0,
            drifted_features_count=0,
            drift_share=None,
            drifted_features=[],
            features=[],
            notes=notes,
            **common,
        )

    results = []
    for feature in features:
        reference_values = reference_df[feature].to_numpy()
        reference_values = reference_values[~np.isnan(reference_values)]
        if reference_values.size == 0:
            raise DriftInputError(f"Reference feature {feature} has no usable values.")
        results.append(
            _feature_drift(feature, reference_values, current_df[feature].to_numpy(), t)
        )

    evaluated = [r for r in results if r.drift_detected is not None]
    drifted = [r.feature for r in evaluated if r.drift_detected]
    if not evaluated:
        notes.append("No feature had enough non-missing current values to evaluate.")
        return DataDriftReport(
            status="insufficient_data",
            dataset_drift=None,
            evaluated_features=0,
            drifted_features_count=0,
            drift_share=None,
            drifted_features=[],
            features=results,
            notes=notes,
            **common,
        )

    share = len(drifted) / len(evaluated)
    dataset_drift = share >= t.drift_share_threshold
    return DataDriftReport(
        status="drift_detected" if dataset_drift else "no_drift",
        dataset_drift=dataset_drift,
        evaluated_features=len(evaluated),
        drifted_features_count=len(drifted),
        drift_share=round(share, 6),
        drifted_features=drifted,
        features=results,
        notes=notes,
        **common,
    )
