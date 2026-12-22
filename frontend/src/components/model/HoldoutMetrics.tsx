import layout from "@/components/ui/Layout.module.css";
import { formatNumber, humanize } from "@/lib/utils";
import type { HoldoutResults } from "@/types/monitoring";

function formatMetric(value: number | string): string {
  return typeof value === "number" ? (Number.isInteger(value) ? formatNumber(value) : String(Number(value.toFixed(4)))) : value;
}

/** Offline held-out test results, reported verbatim with the API's own note. */
export function HoldoutMetrics({ holdout }: { holdout: HoldoutResults }) {
  return (
    <>
      <dl className={layout.dl}>
        {Object.entries(holdout.metrics).map(([name, value]) => (
          <div key={name} style={{ display: "contents" }}>
            <dt>{name === "roc_auc" ? "ROC AUC" : name === "pr_auc" ? "PR AUC" : name === "f1_score" ? "F1 score" : humanize(name)}</dt>
            <dd>{formatMetric(value)}</dd>
          </div>
        ))}
      </dl>
      <p style={{ marginTop: "var(--space-4)", fontSize: "var(--text-xs)", color: "var(--color-text-muted)" }}>
        {holdout.note} Source: {holdout.source}
      </p>
    </>
  );
}
