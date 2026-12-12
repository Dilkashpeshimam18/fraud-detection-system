"use client";

import { useState } from "react";
import { Activity } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, DataTable, EmptyState, ErrorState, Pagination, TableSkeleton, type BadgeTone, type Column } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { SystemStatus } from "@/components/dashboard/SystemStatus";
import { useDriftHistory, useDriftReport } from "@/hooks/use-monitoring";
import { cn, formatDateTime, formatNumber, formatPercent, humanize } from "@/lib/utils";
import type { DriftRunSummary } from "@/types/monitoring";

const PAGE_SIZE = 10;

export function driftTone(status: string | null | undefined): BadgeTone {
  if (!status) return "neutral";
  if (status === "drift_detected" || status === "failed") return "danger";
  if (status === "no_drift" || status === "stable" || status === "completed") return "success";
  return "neutral";
}

const HISTORY_COLUMNS: Column<DriftRunSummary>[] = [
  { key: "completed", header: "Completed (UTC)", cell: (r) => formatDateTime(r.completed_at) },
  { key: "status", header: "Run", cell: (r) => <Badge tone={driftTone(r.status)}>{humanize(r.status)}</Badge> },
  { key: "trigger", header: "Trigger", cell: (r) => humanize(r.trigger), muted: true },
  { key: "data", header: "Data drift", cell: (r) => (r.data_drift_status ? <Badge tone={driftTone(r.data_drift_status)}>{humanize(r.data_drift_status)}</Badge> : "—") },
  { key: "prediction", header: "Prediction drift", cell: (r) => (r.prediction_drift_status ? <Badge tone={driftTone(r.prediction_drift_status)}>{humanize(r.prediction_drift_status)}</Badge> : "—") },
  { key: "features", header: "Drifted features", cell: (r) => formatNumber(r.drifted_features_count), align: "right", numeric: true },
];

function LatestDrift() {
  const query = useDriftReport();
  if (query.isPending) return <TableSkeleton columns={2} rows={4} label="Loading latest drift report" />;
  if (query.isError) return <ErrorState compact error={query.error} title="Could not load the drift report" onRetry={() => void query.refetch()} />;
  const report = query.data;
  if (!report) {
    return <EmptyState compact icon={<Activity size={20} />} title="No drift report yet" description="Reports appear after the first drift run completes." />;
  }
  const data = report.data_drift;
  const prediction = report.prediction_drift;
  return (
    <div className={cn(layout.grid, layout.cols2)}>
      <div>
        <h3 style={{ fontSize: "var(--text-base)", marginBottom: "var(--space-3)" }}>Data drift</h3>
        {data ? (
          <dl className={layout.dl}>
            <dt>Status</dt>
            <dd><Badge tone={driftTone(data.status)}>{humanize(data.status)}</Badge></dd>
            <dt>Drifted features</dt>
            <dd>{formatNumber(data.drifted_features_count)} of {formatNumber(data.evaluated_features)}</dd>
            <dt>Current rows</dt>
            <dd>{formatNumber(data.current_rows)}</dd>
            <dt>Method</dt>
            <dd>{data.method}</dd>
          </dl>
        ) : (
          <p className={layout.note}>Not evaluated in this run.</p>
        )}
      </div>
      <div>
        <h3 style={{ fontSize: "var(--text-base)", marginBottom: "var(--space-3)" }}>Prediction drift</h3>
        {prediction ? (
          <dl className={layout.dl}>
            <dt>Status</dt>
            <dd><Badge tone={driftTone(prediction.status)}>{humanize(prediction.status)}</Badge></dd>
            <dt>Current fraud rate</dt>
            <dd>{formatPercent(prediction.current_fraud_pct)} ({formatNumber(prediction.current_count)} predictions)</dd>
            <dt>Baseline fraud rate</dt>
            <dd>{formatPercent(prediction.baseline_fraud_pct)} ({formatNumber(prediction.baseline_count)} predictions)</dd>
            <dt>Interpretation</dt>
            <dd>{prediction.interpretation}</dd>
          </dl>
        ) : (
          <p className={layout.note}>Not evaluated in this run.</p>
        )}
      </div>
      {report.error && <p className={layout.note}>Run error: {report.error}</p>}
    </div>
  );
}

export function MonitoringView() {
  const [skip, setSkip] = useState(0);
  const history = useDriftHistory({ skip, limit: PAGE_SIZE });
  const latest = useDriftReport();

  return (
    <div className={layout.stack}>
      <SystemStatus />
      <Card>
        <CardHeader
          title="Latest drift report"
          description={latest.data ? `Run ${latest.data.run_id} · completed ${formatDateTime(latest.data.completed_at)}` : "Most recent completed drift run."}
        />
        <CardBody>
          <LatestDrift />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Drift run history" description="Newest first." />
        {history.isPending ? (
          <TableSkeleton columns={HISTORY_COLUMNS.length} label="Loading drift history" />
        ) : history.isError ? (
          <ErrorState error={history.error} title="Could not load drift history" onRetry={() => void history.refetch()} />
        ) : history.data.total === 0 ? (
          <EmptyState compact title="No drift runs yet" description="Drift runs are triggered via the monitoring API or its schedule." />
        ) : (
          <>
            <DataTable caption="Drift run history" columns={HISTORY_COLUMNS} rows={history.data.items} rowKey={(r) => r.run_id} />
            <Pagination skip={history.data.skip} limit={history.data.limit} total={history.data.total} onChange={setSkip} disabled={history.isFetching} />
          </>
        )}
      </Card>
    </div>
  );
}
