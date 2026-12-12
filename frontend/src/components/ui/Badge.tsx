import type { ReactNode } from "react";
import { cn, humanize } from "@/lib/utils";
import type { AlertStatus } from "@/types/alert";
import type { Decision } from "@/types/prediction";
import styles from "./Badge.module.css";

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger" | "analytics";

export function Badge({ tone = "neutral", dot, children, className }: { tone?: BadgeTone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn(styles.badge, styles[tone], className)}>
      {dot && <span className={styles.dot} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function DecisionBadge({ decision }: { decision: Decision }) {
  return (
    <Badge tone={decision === "FRAUD" ? "danger" : "success"} dot>
      {decision === "FRAUD" ? "Fraud" : "Legitimate"}
    </Badge>
  );
}

const ALERT_TONE: Record<AlertStatus, BadgeTone> = { OPEN: "danger", UNDER_REVIEW: "warning", RESOLVED: "success" };

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  return (
    <Badge tone={ALERT_TONE[status]} dot>
      {humanize(status)}
    </Badge>
  );
}
