"use client";

import { useState } from "react";
import { Badge, Card, CardBody, CardHeader, ErrorState, TableSkeleton, type BadgeTone } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { Segmented } from "@/components/ui/Segmented";
import { usePerformance } from "@/hooks/use-monitoring";
import { formatMetric } from "@/lib/model";
import { formatNumber, formatPercent } from "@/lib/utils";
import type { PerformanceReport } from "@/types/monitoring";
import { ConfusionMatrix } from "./ConfusionMatrix";
import styles from "./Model.module.css";

const WINDOWS = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "365d", label: "365 days" },
] as const;
type PerformanceWindow = (typeof WINDOWS)[number]["value"];

const STATUS: Record<PerformanceReport["status"], { tone: BadgeTone; label: string }> = {
  no_ground_truth: { tone: "neutral", label: "No labels yet" },
  insufficient_labels: { tone: "warning", label: "Too few labels" },
  available: { tone: "success", label: "Measured" },
};

/**
 * Live performance from ground-truth labels (GET /monitoring/performance).
 * Precision/recall are shown only when the backend reports them as available;
 * predictions and alert resolutions are never treated as labels.
 */
export function GroundTruthPerformance({ defaultWindow = "30d" }: { defaultWindow?: PerformanceWindow }) {
  const [window, setWindow] = useState<PerformanceWindow>(defaultWindow);
  const query = usePerformance(window);
  const report = query.data;
  const live = report?.status === "available" ? report.live_metrics : null;
  return (
    <Card>
      <CardHeader
        title={
          <span className={styles.headerRow}>
            Ground-truth performance {report && <Badge tone={STATUS[report.status].tone}>{STATUS[report.status].label}</Badge>}
          </span>
        }
        description="Measured only against confirmed outcomes recorded after scoring (e.g. chargebacks or analyst-confirmed labels)."
        actions={<Segmented label="Performance window" options={WINDOWS} value={window} onChange={setWindow} />}
      />
      <CardBody>
        {query.isError && !report ? (
          <ErrorState compact error={query.error} title="Performance data unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : !report ? (
          <TableSkeleton columns={2} rows={4} label="Loading ground-truth performance" />
        ) : (
          <div className={styles.stack}>
            <dl className={layout.dl}>
              <dt>Predictions in window</dt>
              <dd>{formatNumber(report.total_predictions)}</dd>
              <dt>With a confirmed label</dt>
              <dd>{formatNumber(report.labeled_predictions)}</dd>
              <dt>Label coverage</dt>
              <dd>{report.label_coverage === null ? "Unavailable (no predictions)" : formatPercent(report.label_coverage * 100, 2)}</dd>
              <dt>Labels required</dt>
              <dd>At least {formatNumber(report.min_labels_required)}</dd>
            </dl>
            {live ? (
              <>
                <div className={styles.metrics}>
                  {(
                    [
                      ["Precision", live.precision],
                      ["Recall", live.recall],
                      ["F1 score", live.f1_score],
                      ["ROC-AUC", live.roc_auc],
                      ["PR-AUC", live.pr_auc],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className={styles.metric}>
                      <span className={styles.metricLabel}>{label}</span>
                      <span className={styles.metricValue}>{value === null ? "Undefined" : formatMetric(value)}</span>
                    </div>
                  ))}
                </div>
                <ConfusionMatrix matrix={live.confusion_matrix} caption={`Confusion matrix for ${formatNumber(live.sample_size)} labelled predictions`} />
                <p className={styles.footnote}>
                  {formatNumber(live.sample_size)} labelled predictions, {formatNumber(live.positive_labels)} confirmed fraud.
                </p>
              </>
            ) : (
              <p className={layout.note}>
                Precision and recall are not shown: {formatNumber(report.labeled_predictions)} of the required {formatNumber(report.min_labels_required)}{" "}
                labels exist in the last {window}. Predictions are not assumed to be correct, and resolving an alert does not create a label.
              </p>
            )}
            {report.warnings.length > 0 && (
              <ul className={styles.footnote} style={{ margin: 0, paddingLeft: "var(--space-5)" }}>
                {report.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
