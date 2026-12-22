import type { ConfusionMatrix, HoldoutResults } from "@/types/monitoring";

export const OFFLINE_METRICS = [
  { key: "precision", label: "Precision" },
  { key: "recall", label: "Recall" },
  { key: "f1_score", label: "F1 score" },
  { key: "roc_auc", label: "ROC-AUC" },
  { key: "pr_auc", label: "PR-AUC" },
] as const;

/** A metric from the held-out results file, only if it is a finite number. */
export function holdoutNumber(holdout: HoldoutResults | null | undefined, key: string): number | null {
  const value = holdout?.metrics[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Confusion matrix from the held-out results, only when all four counts were
 * recorded. It is never reconstructed from precision/recall (not uniquely possible).
 */
export function holdoutConfusionMatrix(holdout: HoldoutResults | null | undefined): ConfusionMatrix | null {
  const keys = ["true_negatives", "false_positives", "false_negatives", "true_positives"] as const;
  const values = keys.map((k) => holdoutNumber(holdout, k));
  if (values.some((v) => v === null || !Number.isInteger(v) || v < 0)) return null;
  const [tn, fp, fn, tp] = values as number[];
  return { true_negatives: tn!, false_positives: fp!, false_negatives: fn!, true_positives: tp! };
}

/** Format a metric in [0, 1] with up to 4 decimals, e.g. 0.9285714 -> "0.9286". */
export function formatMetric(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return String(Number(value.toFixed(4)));
}
