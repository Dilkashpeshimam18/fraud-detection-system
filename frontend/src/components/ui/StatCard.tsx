import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card } from "./Card";
import { Skeleton } from "./Skeleton";
import styles from "./StatCard.module.css";

export type StatTone = "neutral" | "primary" | "danger" | "warning" | "success" | "analytics";

export interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  loading?: boolean;
  /** When set, the value is replaced by an explicit "Unavailable" state with this reason. */
  unavailable?: string | false | null;
}

export function StatCard({ label, value, hint, icon, tone = "neutral", loading, unavailable }: StatCardProps) {
  return (
    <Card as="div" className={cn(styles.card, styles[tone])}>
      <div className={styles.stat} aria-busy={loading || undefined}>
        <span className={styles.label}>
          {icon && (
            <span className={styles.icon} aria-hidden="true">
              {icon}
            </span>
          )}
          {label}
        </span>
        {loading ? (
          <Skeleton width={96} height={28} />
        ) : unavailable ? (
          <span className={cn(styles.value, styles.unavailable)}>Unavailable</span>
        ) : (
          <span className={styles.value}>{value}</span>
        )}
        {(unavailable || hint) && !loading && <span className={styles.hint}>{unavailable || hint}</span>}
      </div>
    </Card>
  );
}
