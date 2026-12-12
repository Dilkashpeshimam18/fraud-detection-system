"use client";

import { Info } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, DataTable, EmptyState, ErrorState, TableSkeleton, type Column } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { usePerformance, usePredictionSummary } from "@/hooks/use-monitoring";
import { cn, formatNumber, formatPercent, humanize } from "@/lib/utils";
import type { ModelBreakdown } from "@/types/monitoring";

const WINDOW = "30d";

const MODEL_COLUMNS: Column<ModelBreakdown>[] = [
  { key: "name", header: "Model", cell: (m) => <span className="mono">{m.model_name}</span> },
  { key: "version", header: "Version", cell: (m) => m.model_version },
  { key: "threshold", header: "Decision threshold", cell: (m) => m.threshold.toFixed(3), align: "right", numeric: true },
  { key: "total", header: "Predictions", cell: (m) => formatNumber(m.total), align: "right", numeric: true },
  { key: "fraud", header: "Fraud", cell: (m) => formatNumber(m.fraud), align: "right", numeric: true },
  { key: "pct", header: "Fraud rate", cell: (m) => formatPercent(m.fraud_pct), align: "right", numeric: true },
];

function formatMetric(value: number | string): string {
  return typeof value === "number" ? (Number.isInteger(value) ? formatNumber(value) : value.toFixed(4)) : value;
}

export function ModelView() {
  const summary = usePredictionSummary(WINDOW);
  const performance = usePerformance(WINDOW);
  const holdout = performance.data?.historical_holdout;

  return (
    <div className={layout.stack}>
      <p className={layout.note}>
        <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          The API has no model-metadata endpoint yet (registry alias, load time, feature list). This page shows only what the API
          reports today: the models recorded on stored predictions and the offline evaluation results.
        </span>
      </p>

      <Card>
        <CardHeader title="Models in service" description="Models that produced predictions in the last 30 days, from the stored records." />
        {summary.isPending ? (
          <TableSkeleton columns={MODEL_COLUMNS.length} rows={2} label="Loading models" />
        ) : summary.isError ? (
          <ErrorState error={summary.error} title="Could not load model usage" onRetry={() => void summary.refetch()} />
        ) : summary.data.models.length === 0 ? (
          <EmptyState compact title="No predictions in the last 30 days" description="Models appear here once they have scored transactions." />
        ) : (
          <DataTable caption="Models in service" columns={MODEL_COLUMNS} rows={summary.data.models} rowKey={(m) => `${m.model_name}:${m.model_version}`} />
        )}
      </Card>

      <div className={cn(layout.grid, layout.cols2)}>
        <Card>
          <CardHeader
            title="Offline evaluation"
            description="Held-out test results recorded at training time."
            actions={<Badge tone="analytics">Offline</Badge>}
          />
          <CardBody>
            {performance.isPending ? (
              <TableSkeleton columns={2} rows={4} label="Loading evaluation results" />
            ) : performance.isError ? (
              <ErrorState compact error={performance.error} title="Could not load evaluation results" onRetry={() => void performance.refetch()} />
            ) : !holdout ? (
              <EmptyState compact title="No offline results available" description="The API did not report held-out evaluation results." />
            ) : (
              <>
                <dl className={layout.dl}>
                  {Object.entries(holdout.metrics).map(([name, value]) => (
                    <div key={name} style={{ display: "contents" }}>
                      <dt>{humanize(name)}</dt>
                      <dd>{formatMetric(value)}</dd>
                    </div>
                  ))}
                </dl>
                <p style={{ marginTop: "var(--space-4)", fontSize: "var(--text-xs)", color: "var(--color-text-muted)" }}>
                  {holdout.note} Source: {holdout.source}
                </p>
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Live performance" description="Requires ground-truth labels for scored transactions." />
          <CardBody>
            {performance.isPending ? (
              <TableSkeleton columns={2} rows={3} label="Loading live performance" />
            ) : performance.isError ? (
              <ErrorState compact error={performance.error} title="Could not load live performance" />
            ) : performance.data.status !== "available" || !performance.data.live_metrics ? (
              <EmptyState
                compact
                title={performance.data.status === "no_ground_truth" ? "No labels recorded yet" : "Not enough labels yet"}
                description={`${formatNumber(performance.data.labeled_predictions)} of ${formatNumber(performance.data.total_predictions)} predictions in the last 30 days are labelled; at least ${formatNumber(performance.data.min_labels_required)} are needed.`}
              />
            ) : (
              <dl className={layout.dl}>
                <dt>Labelled sample</dt>
                <dd>{formatNumber(performance.data.live_metrics.sample_size)}</dd>
                <dt>Precision</dt>
                <dd>{performance.data.live_metrics.precision?.toFixed(4) ?? "—"}</dd>
                <dt>Recall</dt>
                <dd>{performance.data.live_metrics.recall?.toFixed(4) ?? "—"}</dd>
                <dt>F1 score</dt>
                <dd>{performance.data.live_metrics.f1_score?.toFixed(4) ?? "—"}</dd>
              </dl>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
