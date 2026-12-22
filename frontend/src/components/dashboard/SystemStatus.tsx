"use client";

import { RotateCw } from "lucide-react";
import { Badge, Button, Card, CardHeader, Skeleton, type BadgeTone } from "@/components/ui";
import { useApiHealth } from "@/hooks/use-api-health";
import { useDriftReport, useMonitoringHealth } from "@/hooks/use-monitoring";
import { deriveSystemHealth, driftOutcome, type HealthLevel } from "@/lib/analytics";
import { formatDateTime, formatRelativeTime, humanize } from "@/lib/utils";
import styles from "./Overview.module.css";

const LEVEL: Record<HealthLevel, { tone: BadgeTone; label: string }> = {
  healthy: { tone: "success", label: "Healthy" },
  degraded: { tone: "warning", label: "Degraded" },
  unavailable: { tone: "danger", label: "Unavailable" },
  unknown: { tone: "neutral", label: "Unknown" },
};

function outcomeTone(status: string | null): BadgeTone {
  if (status === "drift_detected") return "danger";
  if (status === "no_drift" || status === "stable") return "success";
  return "neutral";
}

/** Live status from GET /health, GET /monitoring/health and the latest drift report. */
export function SystemStatus() {
  const api = useApiHealth();
  const monitoring = useMonitoringHealth();
  const drift = useDriftReport();
  const items = deriveSystemHealth({
    api: api.state,
    apiModelLoaded: api.modelLoaded,
    monitoring: monitoring.data ?? null,
    monitoringFailed: monitoring.isError,
  });
  const outcome = driftOutcome(drift.data ?? null);
  const latestRun = monitoring.data?.latest_drift_run ?? null;

  return (
    <Card>
      <CardHeader
        title="System health"
        description="Live checks against the fraud API."
        actions={
          <Button
            variant="ghost"
            size="sm"
            icon={<RotateCw size={14} />}
            loading={monitoring.isFetching || api.isRefreshing}
            onClick={() => {
              api.refresh();
              void monitoring.refetch();
              void drift.refetch();
            }}
          >
            Refresh
          </Button>
        }
      />
      <ul className={styles.health}>
        {items.map((item) => (
          <li key={item.key} className={styles.healthItem} data-testid={`health-${item.key}`} data-level={item.level}>
            <div className={styles.healthHead}>
              <span className={styles.healthName}>{item.label}</span>
              <Badge tone={LEVEL[item.level].tone} dot>
                {LEVEL[item.level].label}
              </Badge>
            </div>
            <span className={styles.healthDetail}>{item.detail}</span>
          </li>
        ))}
      </ul>
      <div className={styles.driftReport}>
        <h3 className={styles.subheading} style={{ margin: 0 }}>
          Last drift report
        </h3>
        {drift.isPending ? (
          <Skeleton height={60} />
        ) : drift.isError ? (
          <span className={styles.healthDetail}>The drift report could not be retrieved.</span>
        ) : !drift.data ? (
          <span className={styles.healthDetail}>No drift report is available yet.</span>
        ) : (
          <dl className={styles.driftGrid}>
            <dt>Completed</dt>
            <dd title={formatDateTime(drift.data.completed_at)}>
              {formatRelativeTime(drift.data.completed_at)} · {humanize(drift.data.trigger)} run
              {latestRun && latestRun.run_id !== drift.data.run_id ? " (newer run pending refresh)" : ""}
            </dd>
            <dt>Data drift</dt>
            <dd>{outcome.data ? <Badge tone={outcomeTone(outcome.data)}>{humanize(outcome.data)}</Badge> : "Not evaluated"}</dd>
            <dt>Prediction drift</dt>
            <dd>{outcome.prediction ? <Badge tone={outcomeTone(outcome.prediction)}>{humanize(outcome.prediction)}</Badge> : "Not evaluated"}</dd>
          </dl>
        )}
      </div>
    </Card>
  );
}
