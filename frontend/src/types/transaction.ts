import type { IsoDateTime } from "./api";
import type { PredictionSummary } from "./prediction";

/** Names of the 28 anonymised PCA features V1..V28. */
export type PcaFeature = `V${
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14
  | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28}`;

/**
 * Request body for scoring (TransactionInput, extra fields forbidden).
 * Time: seconds since the first transaction in the dataset (>= 0). Amount >= 0.
 */
export type TransactionInput = { Time: number; Amount: number } & Record<PcaFeature, number>;

/** TransactionSummary: a stored transaction with its raw submitted features. */
export interface TransactionSummary {
  id: number;
  amount: number;
  transaction_time: number;
  transaction_data: Record<string, number>;
  created_at: IsoDateTime;
}

/** TransactionRecord: GET /transactions and /transactions/{id}. */
export interface TransactionRecord extends TransactionSummary {
  prediction: PredictionSummary | null;
}
