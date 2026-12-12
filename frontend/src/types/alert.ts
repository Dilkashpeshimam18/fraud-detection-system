import type { IsoDateTime } from "./api";
import type { PredictionWithTransaction } from "./prediction";

/** `AlertStatus` enum (src/database/models.py). */
export type AlertStatus = "OPEN" | "UNDER_REVIEW" | "RESOLVED";
export const ALERT_STATUSES: readonly AlertStatus[] = ["OPEN", "UNDER_REVIEW", "RESOLVED"];

/**
 * ALLOWED_ALERT_TRANSITIONS from src/database/models.py. RESOLVED is final and
 * forces `is_reviewed = true`; the backend answers 409 for anything else.
 */
export const ALLOWED_ALERT_TRANSITIONS: Readonly<Record<AlertStatus, readonly AlertStatus[]>> = {
  OPEN: ["UNDER_REVIEW", "RESOLVED"],
  UNDER_REVIEW: ["OPEN", "RESOLVED"],
  RESOLVED: [],
};

export interface AlertSummary {
  id: number;
  prediction_id: number;
  status: AlertStatus;
  is_reviewed: boolean;
  created_at: IsoDateTime;
}

/** AlertRecord: GET /alerts, /alerts/{id}, PATCH /alerts/{id}. */
export interface AlertRecord extends AlertSummary {
  prediction: PredictionWithTransaction;
}

/** PATCH body (AlertUpdate): at least one field, no extra fields. */
export interface AlertUpdate {
  status?: AlertStatus;
  is_reviewed?: boolean;
}

export interface AlertListParams {
  skip?: number;
  limit?: number;
  status?: AlertStatus;
  is_reviewed?: boolean;
}
