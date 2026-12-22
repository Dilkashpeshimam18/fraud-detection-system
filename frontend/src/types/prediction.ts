import type { IsoDateTime } from "./api";
import type { AlertSummary } from "./alert";
import type { TransactionInput, TransactionSummary } from "./transaction";

/** `Decision` enum (src/database/models.py). */
export type Decision = "FRAUD" | "LEGITIMATE";
export const DECISIONS: readonly Decision[] = ["FRAUD", "LEGITIMATE"];

/** POST /predict response (PredictionResponse). `decision` is a plain string there. */
export interface PredictionResponse {
  fraud_probability: number;
  prediction: 0 | 1;
  decision: Decision;
  threshold: number;
  transaction_id: number;
  prediction_id: number;
  fraud_alert_created: boolean;
}

export interface BatchPredictionRequest {
  /** 1..1000 transactions. */
  transactions: TransactionInput[];
}

export interface BatchPredictionResponse {
  predictions: PredictionResponse[];
  total_transactions: number;
  fraud_count: number;
}

/** PredictionSummary (ORM): a stored prediction with model metadata. */
export interface PredictionSummary {
  id: number;
  transaction_id: number;
  fraud_probability: number;
  prediction: 0 | 1;
  decision: Decision;
  threshold: number;
  model_name: string;
  /** Registry version ("1") or, for early records, the alias name ("champion"). */
  model_version: string;
  created_at: IsoDateTime;
}

export interface PredictionWithTransaction extends PredictionSummary {
  transaction: TransactionSummary;
}

/** PredictionRecord: GET /predictions and /predictions/{id}. */
export interface PredictionRecord extends PredictionWithTransaction {
  alert: AlertSummary | null;
}

export interface PredictionListParams {
  skip?: number;
  limit?: number;
  decision?: Decision;
}
