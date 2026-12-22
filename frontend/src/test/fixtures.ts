/**
 * Factories for mocked API payloads used only by unit tests. They are never
 * rendered by the application and contain no production data.
 */
import type { AlertRecord } from "@/types/alert";
import type { Page } from "@/types/api";
import type { PredictionRecord, PredictionResponse, PredictionSummary } from "@/types/prediction";
import type { TransactionInput, TransactionRecord } from "@/types/transaction";

export const page = <T,>(items: T[], total = items.length, skip = 0, limit = 20): Page<T> => ({ items, total, skip, limit });

export function input(overrides: Partial<TransactionInput> = {}): TransactionInput {
  const base = { Time: 100, Amount: 25.5 } as TransactionInput;
  for (let i = 1; i <= 28; i += 1) (base as Record<string, number>)[`V${i}`] = i / 100;
  return { ...base, ...overrides };
}

export function predictionSummary(overrides: Partial<PredictionSummary> = {}): PredictionSummary {
  return {
    id: 40,
    transaction_id: 42,
    fraud_probability: 0.8123,
    prediction: 1,
    decision: "FRAUD",
    threshold: 0.345,
    model_name: "test-model",
    model_version: "1",
    created_at: "2026-12-11T10:06:22Z",
    ...overrides,
  };
}

export function transaction(overrides: Partial<TransactionRecord> = {}): TransactionRecord {
  return {
    id: 42,
    amount: 1234.5,
    transaction_time: 3600,
    transaction_data: input({ Amount: 1234.5, Time: 3600 }),
    created_at: "2026-12-11T10:06:22Z",
    prediction: predictionSummary(),
    ...overrides,
  };
}

export function predictionRecord(overrides: Partial<PredictionRecord> = {}): PredictionRecord {
  const summary = predictionSummary(overrides);
  return {
    ...summary,
    transaction: { id: summary.transaction_id, amount: 1234.5, transaction_time: 3600, transaction_data: input(), created_at: summary.created_at },
    alert: { id: 9, prediction_id: summary.id, status: "OPEN", is_reviewed: false, created_at: "2026-12-11T10:06:23Z" },
    ...overrides,
  };
}

export function alert(overrides: Partial<AlertRecord> = {}): AlertRecord {
  const prediction = predictionRecord();
  return {
    id: 9,
    prediction_id: prediction.id,
    status: "OPEN",
    is_reviewed: false,
    created_at: "2026-12-11T10:06:23Z",
    prediction: { ...predictionSummary(), transaction: prediction.transaction },
    ...overrides,
  };
}

export function predictionResponse(overrides: Partial<PredictionResponse> = {}): PredictionResponse {
  return {
    fraud_probability: 0.02,
    prediction: 0,
    decision: "LEGITIMATE",
    threshold: 0.345,
    transaction_id: 100,
    prediction_id: 200,
    fraud_alert_created: false,
    ...overrides,
  };
}

const HEADER = ["Time", ...Array.from({ length: 28 }, (_, i) => `V${i + 1}`), "Amount"];

/** CSV text in the source dataset's column order (optionally with extra columns). */
export function csv(rows: (number | string)[][], header: string[] = HEADER): string {
  return [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
}

/** A valid CSV row: Time, V1..V28, Amount. */
export function csvRow(amount: number | string = 10, time: number | string = 0): (number | string)[] {
  return [time, ...Array.from({ length: 28 }, (_, i) => (i + 1) / 10), amount];
}
