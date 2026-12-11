"""Statistical building blocks for drift detection (pure NumPy/SciPy functions).

PSI (Population Stability Index), with p_i the share of values in bin i:

    PSI = sum_i (p_current_i - p_reference_i) * ln(p_current_i / p_reference_i)

Bins come from reference quantiles, so each holds about the same share of
reference data. Features with few distinct reference values (including
constants) are compared as categories instead, with an "other" bucket for
unseen values. Empty bins are clipped to EPSILON so the logarithm is defined.
Conventional reading: < 0.1 little change, 0.1-0.2 moderate, >= 0.2 significant.

KS: two-sample Kolmogorov-Smirnov test (scipy.stats.ks_2samp), which tests
whether two samples come from the same continuous distribution.
"""

from collections.abc import Sequence

import numpy as np
from scipy import stats

EPSILON = 1e-4

PSI_MODERATE = 0.1

EXACT_KS_MAX_PRODUCT = 10_000


def _clean(values: Sequence[float] | np.ndarray) -> np.ndarray:
    """Return finite float values only (NaN and +/-inf are dropped)."""
    array = np.asarray(values, dtype=float).ravel()
    return array[np.isfinite(array)]


def _psi_from_counts(reference_counts: np.ndarray, current_counts: np.ndarray) -> float:
    reference_share = np.clip(reference_counts / reference_counts.sum(), EPSILON, None)
    current_share = np.clip(current_counts / current_counts.sum(), EPSILON, None)
    return float(np.sum((current_share - reference_share) * np.log(current_share / reference_share)))


def psi(
    reference: Sequence[float] | np.ndarray,
    current: Sequence[float] | np.ndarray,
    bins: int = 10,
) -> float:
    """PSI of ``current`` against ``reference`` using reference-quantile bins.

    Raises:
        ValueError: if either sample has no finite values or ``bins`` < 2.
    """
    if bins < 2:
        raise ValueError("bins must be at least 2")
    reference = _clean(reference)
    current = _clean(current)
    if reference.size == 0 or current.size == 0:
        raise ValueError("PSI needs at least one finite value in each sample")

    categories = np.unique(reference)
    if categories.size <= bins:
        # Discrete or constant feature: one bucket per reference value + "other".
        reference_counts = np.array(
            [np.sum(reference == c) for c in categories] + [0], dtype=float
        )
        known = np.isin(current, categories)
        current_counts = np.array(
            [np.sum(current == c) for c in categories] + [np.sum(~known)], dtype=float
        )
        return _psi_from_counts(reference_counts, current_counts)

    interior = np.unique(np.quantile(reference, np.linspace(0, 1, bins + 1)[1:-1]))
    return psi_from_edges(reference, current, interior, interior_only=True)


def psi_from_edges(
    reference: Sequence[float] | np.ndarray,
    current: Sequence[float] | np.ndarray,
    edges: Sequence[float],
    interior_only: bool = False,
) -> float:
    """PSI using fixed bin edges (e.g. probability bins 0, 0.1, ..., 1).

    With ``interior_only`` the edges are only the cut points; otherwise the
    first and last edges are treated as the outer bounds and values outside
    them fall into the end bins.
    """
    reference = _clean(reference)
    current = _clean(current)
    if reference.size == 0 or current.size == 0:
        raise ValueError("PSI needs at least one finite value in each sample")
    cuts = np.asarray(edges, dtype=float)
    if not interior_only:
        cuts = cuts[1:-1]
    n_bins = cuts.size + 1
    reference_counts = np.bincount(np.searchsorted(cuts, reference, side="right"), minlength=n_bins)
    current_counts = np.bincount(np.searchsorted(cuts, current, side="right"), minlength=n_bins)
    return _psi_from_counts(reference_counts.astype(float), current_counts.astype(float))


def psi_severity(value: float, threshold: float) -> str:
    """Classify a PSI value as "none", "moderate" or "significant"."""
    if value >= threshold:
        return "significant"
    if value >= min(PSI_MODERATE, threshold):
        return "moderate"
    return "none"


def ks_test(
    reference: Sequence[float] | np.ndarray, current: Sequence[float] | np.ndarray
) -> tuple[float, float]:
    """Two-sample KS test; returns ``(statistic, p_value)``."""
    reference = _clean(reference)
    current = _clean(current)
    if reference.size == 0 or current.size == 0:
        raise ValueError("KS test needs at least one finite value in each sample")
    # SciPy's default computes exact p-values for samples up to 10k, which gets
    # very slow for large shifts. The asymptotic p-value is accurate at the
    # sample sizes used here; exact is kept only where it is cheap.
    method = "exact" if reference.size * current.size <= EXACT_KS_MAX_PRODUCT else "asymp"
    result = stats.ks_2samp(reference, current, method=method)
    return float(result.statistic), float(result.pvalue)


def two_proportion_z_test(
    successes_a: int, total_a: int, successes_b: int, total_b: int
) -> tuple[float, float]:
    """Pooled two-sided z-test for a difference between two proportions.

    Returns ``(z, p_value)``. If the pooled proportion is 0 or 1 there is no
    variance, the proportions are identical, and ``(0.0, 1.0)`` is returned.
    """
    if total_a <= 0 or total_b <= 0:
        raise ValueError("Both samples must be non-empty")
    pooled = (successes_a + successes_b) / (total_a + total_b)
    variance = pooled * (1 - pooled) * (1 / total_a + 1 / total_b)
    if variance == 0:
        return 0.0, 1.0
    z = (successes_b / total_b - successes_a / total_a) / np.sqrt(variance)
    return float(z), float(2 * stats.norm.sf(abs(z)))
