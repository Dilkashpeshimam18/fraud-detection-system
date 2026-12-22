import { z } from "zod";
import { ALERT_STATUSES, ALLOWED_ALERT_TRANSITIONS, type AlertStatus, type AlertSummary } from "@/types/alert";

/** Statuses an alert may move to from `current` (backend rules). */
export function allowedNextStatuses(current: AlertStatus): readonly AlertStatus[] {
  return ALLOWED_ALERT_TRANSITIONS[current];
}

export function canTransition(from: AlertStatus, to: AlertStatus): boolean {
  return from === to || ALLOWED_ALERT_TRANSITIONS[from].includes(to);
}

/**
 * Schema for an alert update against the alert's current state. Mirrors the
 * backend: at least one field; only allowed status changes; a resolved alert
 * stays reviewed; RESOLVED is final.
 */
export function alertUpdateSchema(current: Pick<AlertSummary, "status" | "is_reviewed">) {
  return z
    .strictObject({
      status: z.enum(ALERT_STATUSES as [AlertStatus, ...AlertStatus[]]).optional(),
      is_reviewed: z.boolean().optional(),
    })
    .superRefine((value, ctx) => {
      if (value.status === undefined && value.is_reviewed === undefined) {
        ctx.addIssue({ code: "custom", message: "Provide a status or review state." });
        return;
      }
      if (current.status === "RESOLVED") {
        ctx.addIssue({ code: "custom", path: ["status"], message: "A resolved alert cannot be changed." });
        return;
      }
      if (value.status && !canTransition(current.status, value.status)) {
        ctx.addIssue({
          code: "custom",
          path: ["status"],
          message: `Cannot move an alert from ${current.status} to ${value.status}.`,
        });
      }
      if (value.status === "RESOLVED" && value.is_reviewed === false) {
        ctx.addIssue({ code: "custom", path: ["is_reviewed"], message: "A resolved alert must be reviewed." });
      }
    });
}
