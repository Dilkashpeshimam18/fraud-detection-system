import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "@/components/ui";
import styles from "./Overview.module.css";

/** Section title with an explicit data-scope badge (all-time / window / live process). */
export function SectionHeading({
  id,
  title,
  scope,
  scopeTone = "neutral",
  description,
  actions,
}: {
  id: string;
  title: string;
  scope: string;
  scopeTone?: BadgeTone;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={styles.heading}>
      <div className={styles.headingText}>
        <h2 id={id} className={styles.headingTitle}>
          {title}
          <Badge tone={scopeTone}>{scope}</Badge>
        </h2>
        {description && <p className={styles.headingDescription}>{description}</p>}
      </div>
      {actions}
    </div>
  );
}
