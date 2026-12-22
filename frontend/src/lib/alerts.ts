import type { AlertStatus, AlertSummary, AlertUpdate } from "@/types/alert";
import { allowedNextStatuses } from "./validation/alert";

export interface AlertAction {
  key: string;
  label: string;
  intent: AlertUpdate;
  tone: "primary" | "secondary" | "danger";
}

const STATUS_ACTION: Record<AlertStatus, { label: string; tone: AlertAction["tone"] }> = {
  UNDER_REVIEW: { label: "Start review", tone: "primary" },
  OPEN: { label: "Reopen", tone: "secondary" },
  RESOLVED: { label: "Resolve", tone: "danger" },
};

/**
 * Actions offered for an alert, derived only from the backend lifecycle
 * (ALLOWED_ALERT_TRANSITIONS): OPEN -> UNDER_REVIEW | RESOLVED,
 * UNDER_REVIEW -> OPEN | RESOLVED, RESOLVED is final (no actions).
 * The review flag can be toggled while the alert is not resolved.
 */
export function alertActions(alert: Pick<AlertSummary, "status" | "is_reviewed">): AlertAction[] {
  if (alert.status === "RESOLVED") return [];
  const actions: AlertAction[] = allowedNextStatuses(alert.status).map((status) => ({
    key: `status:${status}`,
    label: STATUS_ACTION[status].label,
    intent: { status },
    tone: STATUS_ACTION[status].tone,
  }));
  actions.push(
    alert.is_reviewed
      ? { key: "review:false", label: "Mark not reviewed", intent: { is_reviewed: false }, tone: "secondary" }
      : { key: "review:true", label: "Mark reviewed", intent: { is_reviewed: true }, tone: "secondary" },
  );
  return actions;
}
