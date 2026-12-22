import { PCA_FEATURES } from "./validation/transaction";

/** Column order of the source dataset (creditcard.csv): Time, V1..V28, Amount. */
export const DATASET_ORDER = ["Time", ...PCA_FEATURES, "Amount"] as const;

export type ParsedPastedRow = { values: Record<string, number>; error: null } | { values: null; error: string };

/**
 * Parse one pasted row of 30 numbers in the source dataset's column order
 * (comma, tab or whitespace separated). Nothing is guessed: any other count fails.
 */
export function parsePastedRow(text: string): ParsedPastedRow {
  const parts = text.trim().split(/[\s,;]+/).filter(Boolean);
  if (parts.length !== DATASET_ORDER.length) {
    return { values: null, error: `Expected ${DATASET_ORDER.length} values (Time, V1–V28, Amount), found ${parts.length}.` };
  }
  const values: Record<string, number> = {};
  for (let i = 0; i < parts.length; i += 1) {
    const value = Number(parts[i]);
    if (!Number.isFinite(value)) return { values: null, error: `Value ${i + 1} (${DATASET_ORDER[i]}) is not a number.` };
    values[DATASET_ORDER[i]!] = value;
  }
  return { values, error: null };
}

export type RiskLevel = "flagged" | "not_flagged";

/** Risk classification uses only the model's actual decision threshold (no invented bands). */
export function classifyRisk(probability: number, threshold: number): { level: RiskLevel; label: string; description: string } {
  return probability >= threshold
    ? {
        level: "flagged",
        label: "Flagged as likely fraud",
        description: `The fraud probability is at or above the decision threshold (${threshold}), so the model predicts fraud and an alert is raised.`,
      }
    : {
        level: "not_flagged",
        label: "Below the fraud threshold",
        description: `The fraud probability is below the decision threshold (${threshold}), so the model predicts the transaction is legitimate.`,
      };
}
