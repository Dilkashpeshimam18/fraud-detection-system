"use client";

import { Badge, Card, CardBody, CardHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { usePerformance } from "@/hooks/use-monitoring";
import { formatMetric, holdoutConfusionMatrix, holdoutNumber, OFFLINE_METRICS } from "@/lib/model";
import { ConfusionMatrix } from "./ConfusionMatrix";
import styles from "./Model.module.css";

/** Held-out test results as reported by the API (verbatim file contents, never recomputed). */
export function OfflineEvaluation() {
  // Same query (and cache entry) as the ground-truth panel's default window.
  const query = usePerformance("30d");
  const holdout = query.data?.historical_holdout ?? null;
  const matrix = holdoutConfusionMatrix(holdout);
  const recordedModel = holdout?.metrics.model;
  const recordedThreshold = holdoutNumber(holdout, "threshold");
  return (
    <Card>
      <CardHeader
        title="Offline evaluation — held-out test set"
        description="Recorded once at training time on data the model never saw. Not a measurement of live production performance."
        actions={<Badge tone="analytics">Offline</Badge>}
      />
      <CardBody>
        {query.isPending ? (
          <TableSkeleton columns={3} rows={3} label="Loading offline evaluation" />
        ) : query.isError ? (
          <ErrorState compact error={query.error} title="Could not load evaluation results" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : !holdout ? (
          <EmptyState compact title="No offline results available" description="The API did not report held-out evaluation results." />
        ) : (
          <div className={styles.stack}>
            <div className={styles.metrics}>
              {OFFLINE_METRICS.map((metric) => (
                <div key={metric.key} className={styles.metric}>
                  <span className={styles.metricLabel}>{metric.label}</span>
                  <span className={styles.metricValue}>{formatMetric(holdoutNumber(holdout, metric.key))}</span>
                </div>
              ))}
            </div>
            <dl className={layout.dl}>
              <dt>Evaluated model</dt>
              <dd>{typeof recordedModel === "string" ? recordedModel : "Not recorded"}</dd>
              <dt>Threshold used</dt>
              <dd>{recordedThreshold ?? "Not recorded"}</dd>
              <dt>Source</dt>
              <dd className="mono">{holdout.source}</dd>
            </dl>
            <div>
              <h3 className={styles.subheading}>Confusion matrix</h3>
              {matrix ? (
                <ConfusionMatrix matrix={matrix} caption="Held-out confusion matrix" />
              ) : (
                <p className={layout.note}>
                  Not recorded in the held-out results file, so it is not shown. It cannot be reconstructed from precision and recall alone.
                </p>
              )}
            </div>
            <p className={styles.footnote}>{holdout.note}</p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
