import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import styles from "./Skeleton.module.css";

export function Skeleton({ width = "100%", height = 14, className }: { width?: number | string; height?: number | string; className?: string }) {
  return <span className={cn(styles.skeleton, className)} style={{ width, height }} aria-hidden="true" />;
}

/** Placeholder rows for tables while data loads. */
export function TableSkeleton({ rows = 5, columns = 5, label = "Loading data" }: { rows?: number; columns?: number; label?: string }) {
  return (
    <div className={styles.rows} role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className={styles.row} style={{ "--columns": columns } as CSSProperties}>
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} height={12} width={c === 0 ? "60%" : "85%"} />
          ))}
        </div>
      ))}
    </div>
  );
}
