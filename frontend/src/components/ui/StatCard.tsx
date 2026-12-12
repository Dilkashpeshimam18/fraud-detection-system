import type { ReactNode } from "react";
import { Card } from "./Card";
import { Skeleton } from "./Skeleton";
import styles from "./StatCard.module.css";

export function StatCard({ label, value, hint, icon, loading }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; loading?: boolean }) {
  return (
    <Card as="div">
      <div className={styles.stat}>
        <span className={styles.label}>
          {icon}
          {label}
        </span>
        <span className={styles.value}>{loading ? <Skeleton width={96} height={28} /> : value}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </div>
    </Card>
  );
}
