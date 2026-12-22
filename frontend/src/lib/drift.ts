import type { BadgeTone } from "@/components/ui";
import type { FeatureDrift } from "@/types/monitoring";

/** Badge tone for drift/run statuses. "insufficient_data" is neutral: nothing was concluded. */
export function driftTone(status: string | null | undefined): BadgeTone {
  if (!status) return "neutral";
  if (status === "drift_detected" || status === "drift" || status === "failed") return "danger";
  if (status === "no_drift" || status === "stable" || status === "completed") return "success";
  if (status === "insufficient_data") return "neutral";
  return "neutral";
}

/** Drifted features first, then by PSI (largest first); features without a PSI last. */
export function sortFeatures(features: FeatureDrift[]): FeatureDrift[] {
  const rank = (f: FeatureDrift) => (f.status === "drift" ? 0 : f.status === "no_drift" ? 1 : 2);
  return [...features].sort((a, b) => rank(a) - rank(b) || (b.psi ?? -1) - (a.psi ?? -1) || a.feature.localeCompare(b.feature, "en", { numeric: true }));
}

/** Format a statistic (PSI, KS, z) or a p-value; null stays explicit. */
export function formatStat(value: number | null | undefined, digits = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value !== 0 && Math.abs(value) < 10 ** -digits) return value.toExponential(2);
  return value.toFixed(digits);
}
