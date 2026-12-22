import { describe, expect, it } from "vitest";
import { parseRecordId } from "@/hooks/use-detail-param";
import { predictionRecord, transaction } from "@/test/fixtures";
import type { FeatureDrift, HoldoutResults } from "@/types/monitoring";
import { alertActions } from "./alerts";
import { driftTone, formatStat, sortFeatures } from "./drift";
import { formatMetric, holdoutConfusionMatrix, holdoutNumber } from "./model";
import { classifyRisk, parsePastedRow } from "./prediction";
import { orderedFeatures, rowFromPrediction, rowFromTransaction } from "./transactions";

describe("alert actions follow the backend lifecycle", () => {
  it("OPEN can start review or resolve", () => {
    expect(alertActions({ status: "OPEN", is_reviewed: false }).map((a) => a.intent)).toEqual([
      { status: "UNDER_REVIEW" },
      { status: "RESOLVED" },
      { is_reviewed: true },
    ]);
  });

  it("UNDER_REVIEW can reopen or resolve", () => {
    expect(alertActions({ status: "UNDER_REVIEW", is_reviewed: true }).map((a) => a.label)).toEqual(["Reopen", "Resolve", "Mark not reviewed"]);
  });

  it("RESOLVED is final", () => {
    expect(alertActions({ status: "RESOLVED", is_reviewed: true })).toEqual([]);
  });
});

describe("risk classification", () => {
  it("uses only the decision threshold", () => {
    expect(classifyRisk(0.345, 0.345).level).toBe("flagged");
    expect(classifyRisk(0.3449, 0.345).level).toBe("not_flagged");
    expect(classifyRisk(0.9, 0.345).description).toContain("0.345");
  });
});

describe("pasted rows", () => {
  it("accepts 30 values in dataset order", () => {
    const values = Array.from({ length: 30 }, (_, i) => i);
    const parsed = parsePastedRow(values.join(", "));
    expect(parsed.error).toBeNull();
    expect(parsed.values).toMatchObject({ Time: 0, V1: 1, V28: 28, Amount: 29 });
  });

  it("rejects other counts and non-numbers", () => {
    expect(parsePastedRow("1,2,3").error).toMatch(/found 3/);
    expect(parsePastedRow([...Array(29).fill(1), "x"].join(",")).error).toMatch(/Amount/);
  });
});

describe("transaction rows", () => {
  it("normalise both endpoints to the same shape", () => {
    const fromTx = rowFromTransaction(transaction());
    const fromPrediction = rowFromPrediction(predictionRecord());
    expect(fromTx).toMatchObject({ transactionId: 42, amount: 1234.5 });
    expect(fromPrediction).toMatchObject({ transactionId: 42, amount: 1234.5 });
    expect(fromPrediction.prediction).not.toHaveProperty("alert");
    expect(fromPrediction.prediction).not.toHaveProperty("transaction");
  });

  it("order features as Time, Amount, V1..V28", () => {
    expect(orderedFeatures({ V2: 2, Amount: 1, V10: 10, Time: 0, V1: 1 }).map(([k]) => k)).toEqual(["Time", "Amount", "V1", "V2", "V10"]);
  });

  it("parse record ids strictly", () => {
    expect(parseRecordId("42")).toBe(42);
    for (const bad of [null, "", "0", "-1", "1.5", "abc", "99999999999"]) expect(parseRecordId(bad)).toBeNull();
  });
});

describe("offline evaluation helpers", () => {
  const holdout: HoldoutResults = { source: "artifacts/final_test_results.json", note: "offline", metrics: { model: "BRF", precision: 0.9285714, threshold: 0.345 } };

  it("never reconstructs a confusion matrix that was not recorded", () => {
    expect(holdoutConfusionMatrix(holdout)).toBeNull();
    const full = { ...holdout, metrics: { ...holdout.metrics, true_negatives: 10, false_positives: 1, false_negatives: 2, true_positives: 3 } };
    expect(holdoutConfusionMatrix(full)).toEqual({ true_negatives: 10, false_positives: 1, false_negatives: 2, true_positives: 3 });
  });

  it("reads numeric metrics only and formats them", () => {
    expect(holdoutNumber(holdout, "precision")).toBeCloseTo(0.9285714);
    expect(holdoutNumber(holdout, "model")).toBeNull();
    expect(formatMetric(0.9285714)).toBe("0.9286");
    expect(formatMetric(null)).toBe("—");
  });
});

describe("drift helpers", () => {
  const feature = (name: string, status: FeatureDrift["status"], psi: number | null) =>
    ({ feature: name, status, psi, drift_detected: status === "drift", current_samples: 1, current_missing_share: 0, constant_in_reference: false, constant_in_current: false }) as FeatureDrift;

  it("sorts drifted features first, then by PSI", () => {
    const sorted = sortFeatures([feature("V2", "no_drift", 0.1), feature("V1", "drift", 0.3), feature("V3", "insufficient_data", null), feature("V4", "no_drift", 0.15)]);
    expect(sorted.map((f) => f.feature)).toEqual(["V1", "V4", "V2", "V3"]);
  });

  it("treats insufficient data as inconclusive, not healthy", () => {
    expect(driftTone("insufficient_data")).toBe("neutral");
    expect(driftTone("drift_detected")).toBe("danger");
    expect(driftTone("stable")).toBe("success");
  });

  it("formats statistics and tiny p-values", () => {
    expect(formatStat(null)).toBe("—");
    expect(formatStat(0.123456)).toBe("0.1235");
    expect(formatStat(0.0000012)).toBe("1.20e-6");
  });
});
