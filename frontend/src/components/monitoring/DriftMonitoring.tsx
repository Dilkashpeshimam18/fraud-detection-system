"use client";

import { useState } from "react";
import { Activity, Play } from "lucide-react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Pagination,
  Spinner,
  TableSkeleton,
  type Column,
} from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { useDriftHistory, useDriftReport, useDriftRunReport, useMonitoringHealth, useRunDrift } from "@/hooks/use-monitoring";
import { driftTone, formatStat, sortFeatures } from "@/lib/drift";
import { toApiError } from "@/lib/errors";
import { formatDateTime, formatNumber, formatPercent, humanize } from "@/lib/utils";
import type { DataDriftReport, DriftRunReport, DriftRunSummary, FeatureDrift, PredictionDriftReport } from "@/types/monitoring";
import styles from "./Monitoring.module.css";

const HISTORY_PAGE = 10;

const FEATURE_COLUMNS: Column<FeatureDrift>[] = [
  { key: "feature", header: "Feature", cell: (f) => <span className="mono">{f.feature}</span> },
  { key: "status", header: "Status", cell: (f) => <Badge tone={driftTone(f.status)}>{humanize(f.status)}</Badge> },
  { key: "psi", header: "PSI", cell: (f) => formatStat(f.psi), align: "right", numeric: true },
  { key: "severity", header: "PSI severity", cell: (f) => (f.psi_severity ? humanize(f.psi_severity) : "—"), muted: true },
  { key: "ks", header: "KS statistic", cell: (f) => formatStat(f.ks_statistic), align: "right", numeric: true },
  { key: "p", header: "KS p-value", cell: (f) => formatStat(f.ks_pvalue), align: "right", numeric: true },
  { key: "refMean", header: "Reference mean", cell: (f) => formatStat(f.reference_mean, 3), align: "right", numeric: true, muted: true },
  { key: "curMean", header: "Current mean", cell: (f) => formatStat(f.current_mean, 3), align: "right", numeric: true, muted: true },
  { key: "samples", header: "Samples", cell: (f) => formatNumber(f.current_samples), align: "right", numeric: true, muted: true },
];

function DataDrift({ report }: { report: DataDriftReport }) {
  return (
    <div>
      <h3 className={styles.subheading}>
        Data (feature) drift <Badge tone={driftTone(report.status)}>{humanize(report.status)}</Badge>
      </h3>
      <dl className={layout.dl}>
        <dt>Dataset drift</dt>
        <dd>{report.dataset_drift === null ? "Not evaluated" : report.dataset_drift ? "Yes" : "No"}</dd>
        <dt>Drifted features</dt>
        <dd>
          {formatNumber(report.drifted_features_count)} of {formatNumber(report.evaluated_features)}
          {report.drift_share !== null ? ` (${formatPercent(report.drift_share * 100)})` : ""}
        </dd>
        <dt>Rows compared</dt>
        <dd>
          {formatNumber(report.current_rows)} current vs {report.reference_rows === null ? "—" : formatNumber(report.reference_rows)} reference
        </dd>
        {report.window && (
          <>
            <dt>Window</dt>
            <dd>
              {report.window.label} ({formatDateTime(report.window.start)} – {formatDateTime(report.window.end)})
            </dd>
          </>
        )}
        <dt>Method</dt>
        <dd>{report.method}</dd>
      </dl>
      {report.notes.length > 0 && (
        <ul className={styles.list}>
          {report.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PredictionDrift({ report }: { report: PredictionDriftReport }) {
  return (
    <div>
      <h3 className={styles.subheading}>
        Prediction drift <Badge tone={driftTone(report.status)}>{humanize(report.status)}</Badge>
      </h3>
      <dl className={layout.dl}>
        <dt>Current window</dt>
        <dd>
          {formatNumber(report.current_count)} predictions · {formatPercent(report.current_fraud_pct, 2)} predicted fraud
        </dd>
        <dt>Baseline window</dt>
        <dd>
          {formatNumber(report.baseline_count)} predictions · {formatPercent(report.baseline_fraud_pct, 2)} predicted fraud
        </dd>
        <dt>Fraud-rate change</dt>
        <dd>{report.fraud_pct_change_pp === null ? "—" : `${report.fraud_pct_change_pp > 0 ? "+" : ""}${report.fraud_pct_change_pp.toFixed(2)} pp`}</dd>
        <dt>Fraud-rate z / p-value</dt>
        <dd>
          {formatStat(report.fraud_rate_z, 3)} / {formatStat(report.fraud_rate_pvalue)}
        </dd>
        <dt>Probability PSI</dt>
        <dd>{formatStat(report.probability_psi)}</dd>
        <dt>Probability KS / p-value</dt>
        <dd>
          {formatStat(report.probability_ks_statistic)} / {formatStat(report.probability_ks_pvalue)}
        </dd>
      </dl>
      {report.reasons.length > 0 && (
        <ul className={styles.list}>
          {report.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      <p className={styles.interpretation} style={{ marginTop: "var(--space-3)" }}>
        {report.interpretation}
      </p>
    </div>
  );
}

function DriftReportDetail({ report }: { report: DriftRunReport }) {
  return (
    <div className={layout.stack}>
      {report.status === "failed" && (
        <p className={layout.note} role="alert">
          This run failed{report.error ? `: ${report.error}` : "."}
        </p>
      )}
      <div className={styles.reportGrid}>
        {report.data_drift ? <DataDrift report={report.data_drift} /> : <p className={layout.note}>Data drift was not evaluated in this run.</p>}
        {report.prediction_drift ? (
          <PredictionDrift report={report.prediction_drift} />
        ) : (
          <p className={layout.note}>Prediction drift was not evaluated in this run.</p>
        )}
      </div>
    </div>
  );
}

/** Drift reports, feature-level results, history and the background run action. */
export function DriftMonitoring() {
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  const [historySkip, setHistorySkip] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [activeRun, setActiveRun] = useState<{ id: string; startedAt: number } | null>(null);

  const health = useMonitoringHealth();
  const latest = useDriftReport();
  const selected = useDriftReport(selectedRun ?? undefined);
  const history = useDriftHistory({ skip: historySkip, limit: HISTORY_PAGE });
  const runDrift = useRunDrift();
  const activeReport = useDriftRunReport(activeRun?.id ?? null, activeRun?.startedAt ?? null);

  const waiting = activeRun !== null && !activeReport.data;
  const runInProgress = waiting || health.data?.drift_run_in_progress === true || runDrift.isPending;
  const shown = selectedRun ? selected : latest;
  const report = shown.data ?? null;

  const start = () => {
    runDrift.mutate(
      {},
      {
        onSuccess: (accepted) => {
          setConfirming(false);
          setActiveRun({ id: accepted.run_id, startedAt: Date.now() });
          setSelectedRun(accepted.run_id);
          toast.success("Drift run started", { description: "The report appears here when the background run finishes." });
        },
        onError: (error) => {
          setConfirming(false);
          const apiError = toApiError(error);
          toast.error(apiError.status === 409 ? "A drift run is already in progress" : "Could not start a drift run", { description: apiError.message });
        },
      },
    );
  };

  const historyColumns: Column<DriftRunSummary>[] = [
    { key: "completed", header: "Completed (UTC)", cell: (r) => formatDateTime(r.completed_at) },
    { key: "status", header: "Run", cell: (r) => <Badge tone={driftTone(r.status)}>{humanize(r.status)}</Badge> },
    { key: "trigger", header: "Trigger", cell: (r) => humanize(r.trigger), muted: true },
    { key: "data", header: "Data drift", cell: (r) => (r.data_drift_status ? <Badge tone={driftTone(r.data_drift_status)}>{humanize(r.data_drift_status)}</Badge> : "—") },
    {
      key: "prediction",
      header: "Prediction drift",
      cell: (r) => (r.prediction_drift_status ? <Badge tone={driftTone(r.prediction_drift_status)}>{humanize(r.prediction_drift_status)}</Badge> : "—"),
    },
    { key: "features", header: "Drifted features", cell: (r) => formatNumber(r.drifted_features_count), align: "right", numeric: true },
    {
      key: "view",
      header: <span className="visually-hidden">Actions</span>,
      align: "right",
      cell: (r) => {
        const isShown = (selectedRun ?? latest.data?.run_id) === r.run_id;
        return (
          <Button variant="ghost" size="sm" disabled={isShown} onClick={() => setSelectedRun(r.run_id)} aria-label={`Show drift run completed ${formatDateTime(r.completed_at)}`}>
            {isShown ? "Shown" : "View"}
          </Button>
        );
      },
    },
  ];

  return (
    <div className={layout.stack}>
      <Card>
        <CardHeader
          title="Drift report"
          description={
            report
              ? `Run ${report.run_id.slice(0, 8)} · ${humanize(report.trigger)} · completed ${formatDateTime(report.completed_at)}${selectedRun && selectedRun !== latest.data?.run_id ? " (historical run)" : " (latest)"}`
              : "Feature drift against the training reference and prediction drift against a recent baseline."
          }
          actions={
            <div className={styles.toolbar}>
              {runInProgress && (
                <span className={styles.running}>
                  <Spinner label="Drift run in progress" /> Drift run in progress
                </span>
              )}
              {selectedRun && selectedRun !== latest.data?.run_id && (
                <Button variant="ghost" size="sm" onClick={() => setSelectedRun(null)}>
                  Show latest
                </Button>
              )}
              <Button size="sm" icon={<Play size={14} />} disabled={runInProgress} onClick={() => setConfirming(true)}>
                Run drift check
              </Button>
            </div>
          }
        />
        <CardBody>
          {selectedRun && selectedRun === activeRun?.id && waiting ? (
            <EmptyState
              compact
              icon={<Activity size={20} />}
              title="Computing drift…"
              description="Checking for the report every 5 seconds while this page is open (for up to 10 minutes)."
            />
          ) : shown.isPending ? (
            <TableSkeleton columns={2} rows={6} label="Loading drift report" />
          ) : shown.isError ? (
            <ErrorState compact error={shown.error} title="Could not load the drift report" onRetry={() => void shown.refetch()} retrying={shown.isFetching} />
          ) : !report ? (
            <EmptyState compact icon={<Activity size={20} />} title="No drift report yet" description="Run a drift check to create the first report." />
          ) : (
            <DriftReportDetail report={report} />
          )}
        </CardBody>
      </Card>

      {report?.data_drift && report.data_drift.features.length > 0 && (
        <Card>
          <CardHeader
            title="Feature-level drift"
            description={`PSI threshold ${report.data_drift.thresholds.psi_threshold ?? "—"} · KS α ${report.data_drift.thresholds.ks_alpha ?? "—"} · minimum ${report.data_drift.thresholds.min_samples ?? "—"} samples. Drifted features first.`}
          />
          <DataTable caption="Feature-level drift results" columns={FEATURE_COLUMNS} rows={sortFeatures(report.data_drift.features)} rowKey={(f) => f.feature} stackOnMobile />
        </Card>
      )}

      <Card>
        <CardHeader title="Drift run history" description="Stored drift runs, newest first." />
        {history.isPending ? (
          <TableSkeleton columns={historyColumns.length} label="Loading drift history" />
        ) : history.isError ? (
          <ErrorState error={history.error} title="Could not load drift history" onRetry={() => void history.refetch()} retrying={history.isFetching} />
        ) : history.data.total === 0 ? (
          <EmptyState compact title="No drift runs yet" description="Runs appear here after a manual, API or scheduled drift check." />
        ) : (
          <>
            <DataTable caption="Drift run history" columns={historyColumns} rows={history.data.items} rowKey={(r) => r.run_id} stackOnMobile />
            <Pagination skip={history.data.skip} limit={history.data.limit} total={history.data.total} onChange={setHistorySkip} disabled={history.isFetching} />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={confirming}
        title="Run a drift check now?"
        description="Feature and prediction drift are computed in the background over the server's configured windows, and a new report is stored. It reads data only; predictions and the model are not changed."
        confirmLabel="Start drift run"
        loading={runDrift.isPending}
        onConfirm={start}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
