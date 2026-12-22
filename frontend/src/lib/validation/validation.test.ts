import { describe, expect, it } from "vitest";
import { alertUpdateSchema, allowedNextStatuses, canTransition } from "./alert";
import { labelInputSchema, windowSchema, windowToMinutes } from "./monitoring";
import { batchInputSchema, PCA_FEATURES, transactionInputSchema } from "./transaction";

function validInput(): Record<string, number> {
  return { Time: 0, Amount: 10.5, ...Object.fromEntries(PCA_FEATURES.map((f) => [f, 0.1])) };
}

describe("transaction input schema", () => {
  it("accepts a complete transaction", () => {
    expect(transactionInputSchema.safeParse(validInput()).success).toBe(true);
    expect(PCA_FEATURES).toHaveLength(28);
  });
  it("rejects negative amounts, missing and extra fields, non-finite values", () => {
    expect(transactionInputSchema.safeParse({ ...validInput(), Amount: -1 }).success).toBe(false);
    const missing = validInput();
    delete missing.V28;
    expect(transactionInputSchema.safeParse(missing).success).toBe(false);
    expect(transactionInputSchema.safeParse({ ...validInput(), Class: 1 }).success).toBe(false);
    expect(transactionInputSchema.safeParse({ ...validInput(), V3: Number.POSITIVE_INFINITY }).success).toBe(false);
  });
  it("limits batches to 1..1000", () => {
    expect(batchInputSchema.safeParse({ transactions: [] }).success).toBe(false);
    expect(batchInputSchema.safeParse({ transactions: [validInput()] }).success).toBe(true);
    expect(batchInputSchema.safeParse({ transactions: Array.from({ length: 1001 }, validInput) }).success).toBe(false);
  });
});

describe("alert transitions", () => {
  it("mirrors the backend lifecycle", () => {
    expect(allowedNextStatuses("OPEN")).toEqual(["UNDER_REVIEW", "RESOLVED"]);
    expect(allowedNextStatuses("UNDER_REVIEW")).toEqual(["OPEN", "RESOLVED"]);
    expect(allowedNextStatuses("RESOLVED")).toEqual([]);
    expect(canTransition("RESOLVED", "OPEN")).toBe(false);
    expect(canTransition("OPEN", "OPEN")).toBe(true);
  });
  it("validates updates against the current state", () => {
    const open = alertUpdateSchema({ status: "OPEN", is_reviewed: false });
    expect(open.safeParse({}).success).toBe(false);
    expect(open.safeParse({ status: "UNDER_REVIEW" }).success).toBe(true);
    expect(open.safeParse({ status: "RESOLVED", is_reviewed: false }).success).toBe(false);
    expect(open.safeParse({ is_reviewed: true }).success).toBe(true);
    expect(open.safeParse({ status: "OPEN", extra: 1 }).success).toBe(false);
    const resolved = alertUpdateSchema({ status: "RESOLVED", is_reviewed: true });
    expect(resolved.safeParse({ is_reviewed: false }).success).toBe(false);
    expect(resolved.safeParse({ status: "OPEN" }).success).toBe(false);
  });
});

describe("window schema", () => {
  it("matches the backend pattern and 1m..365d range", () => {
    expect(windowToMinutes("24h")).toBe(1440);
    for (const ok of ["1m", "30m", "24h", "7d", "365d"]) expect(windowSchema.safeParse(ok).success).toBe(true);
    for (const bad of ["0m", "366d", "24", "1w", "12345m", "-1h", " 1h"]) expect(windowSchema.safeParse(bad).success).toBe(false);
  });
});

describe("label schema", () => {
  it("validates labels like the backend", () => {
    expect(labelInputSchema.safeParse({ actual_label: 1, label_source: "chargeback" }).success).toBe(true);
    expect(labelInputSchema.safeParse({ actual_label: 2, label_source: "x" }).success).toBe(false);
    expect(labelInputSchema.safeParse({ actual_label: 0, label_source: "Analyst Review" }).success).toBe(false);
    expect(labelInputSchema.safeParse({ actual_label: 0, label_source: "a", labeled_at: "2026-01-01T00:00:00" }).success).toBe(false);
    expect(labelInputSchema.safeParse({ actual_label: 0, label_source: "a", labeled_at: "2026-01-01T00:00:00Z" }).success).toBe(true);
    expect(labelInputSchema.safeParse({ actual_label: 0, label_source: "a", labeled_at: "2999-01-01T00:00:00Z" }).success).toBe(false);
  });
});
