"use client";

import { Badge, Card, CardBody, CardHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ui";
import { HoldoutMetrics } from "@/components/model/HoldoutMetrics";
import { usePerformance } from "@/hooks/use-monitoring";
import { formatNumber, formatPercent } from "@/lib/utils";
import styles from "./Overview.module.css";

const STATUS_LABEL = {
  no_ground_truth: "No labels",
  insufficient_labels: "Too few labels",
  available: "Measured",
} as const;

/**
 * Predictions are not outcomes. Live precision/recall exist only when enough
 * predictions have ground-truth labels; offline holdout metrics are shown
 * separately and labelled as such.
 */
export function GroundTruthPanel({ window }: { window: string }) {
  const query = usePerformance(window);
  const report = query.data;
  return (
    <Card>
      <CardHeader
        title="Model performance"
        description="Confirmed outcomes (ground-truth labels) versus offline evaluation."
        actions={report ? <Badge tone={report.status === "available" ? "success" : "neutral"}>{STATUS_LABEL[report.status]}</Badge> : undefined}
      />
      <CardBody>
        {query.isError && !report ? (
          <ErrorState compact error={query.error} title="Performance data unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : !report ? (
          <TableSkeleton columns={2} rows={4} label="Loading model performance" />
        ) : (
          <div className={styles.split}>
            <div>
              <h3 className={styles.subheading}>Live performance · last {window}</h3>
              <dl className={styles.statList}>
                <dt>Predictions with a confirmed label</dt>
                <dd>
                  {formatNumber(report.labeled_predictions)} of {formatNumber(report.total_predictions)}
                </dd>
                <dt>Label coverage</dt>
                <dd>{report.label_coverage === null ? "—" : formatPercent(report.label_coverage * 100)}</dd>
                {report.live_metrics && report.status === "available" ? (
                  <>
                    <dt>Precision</dt>
                    <dd>{report.live_metrics.precision?.toFixed(4) ?? "—"}</dd>
                    <dt>Recall</dt>
                    <dd>{report.live_metrics.recall?.toFixed(4) ?? "—"}</dd>
                    <dt>F1 score</dt>
                    <dd>{report.live_metrics.f1_score?.toFixed(4) ?? "—"}</dd>
                  </>
                ) : null}
              </dl>
              {report.status !== "available" && (
                <p className={styles.muted} style={{ marginTop: "var(--space-3)" }}>
                  Live precision and recall need at least {formatNumber(report.min_labels_required)} labelled predictions in the window.
                  Predictions are not assumed to be correct.
                </p>
              )}
            </div>
            <hr className={styles.divider} />
            <div>
              <h3 className={styles.subheading} style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
                Offline evaluation <Badge tone="analytics">Held-out test set</Badge>
              </h3>
              {report.historical_holdout ? (
                <HoldoutMetrics holdout={report.historical_holdout} />
              ) : (
                <EmptyState compact title="No offline results reported" />
              )}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
