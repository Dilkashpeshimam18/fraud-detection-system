import type { PredictionRecord, PredictionSummary } from "@/types/prediction";
import type { TransactionRecord } from "@/types/transaction";

/**
 * One transaction row, whichever endpoint supplied it. GET /transactions has no
 * decision filter, but every transaction has at most one prediction (unique FK),
 * so "transactions with decision X" is exactly GET /predictions?decision=X; both
 * are paginated server-side and normalised here.
 */
export interface TransactionRow {
  transactionId: number;
  amount: number;
  /** Seconds since the first transaction of the source dataset (the `Time` input). */
  transactionTime: number;
  receivedAt: string;
  prediction: PredictionSummary | null;
}

export function rowFromTransaction(record: TransactionRecord): TransactionRow {
  return {
    transactionId: record.id,
    amount: record.amount,
    transactionTime: record.transaction_time,
    receivedAt: record.created_at,
    prediction: record.prediction,
  };
}

export function rowFromPrediction(record: PredictionRecord): TransactionRow {
  const { transaction } = record;
  const prediction: PredictionSummary = {
    id: record.id,
    transaction_id: record.transaction_id,
    fraud_probability: record.fraud_probability,
    prediction: record.prediction,
    decision: record.decision,
    threshold: record.threshold,
    model_name: record.model_name,
    model_version: record.model_version,
    created_at: record.created_at,
  };
  return {
    transactionId: transaction.id,
    amount: transaction.amount,
    transactionTime: transaction.transaction_time,
    receivedAt: transaction.created_at,
    prediction,
  };
}

/** Feature values in model order: Time, Amount, then V1..V28 (only keys present in the record). */
export function orderedFeatures(data: Record<string, number>): [string, number][] {
  const order = ["Time", "Amount", ...Array.from({ length: 28 }, (_, i) => `V${i + 1}`)];
  const known = order.filter((key) => key in data).map((key) => [key, data[key]!] as [string, number]);
  const extra = Object.keys(data)
    .filter((key) => !order.includes(key))
    .sort()
    .map((key) => [key, data[key]!] as [string, number]);
  return [...known, ...extra];
}
