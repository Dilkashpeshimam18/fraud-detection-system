"use client";

import { RotateCw } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, Skeleton } from "@/components/ui";
import { useApiHealth } from "@/hooks/use-api-health";
import { useMonitoringHealth } from "@/hooks/use-monitoring";
import { formatDateTime, humanize } from "@/lib/utils";
import type { ComponentStatus } from "@/types/monitoring";
import styles from "./SystemStatus.module.css";

function componentTone(status: ComponentStatus["status"]) {
  return status === "up" || status === "available" ? "success" : "danger";
}

/** Live component status from GET /health and GET /monitoring/health. */
export function SystemStatus() {
  const api = useApiHealth();
  const monitoring = useMonitoringHealth();
  const health = monitoring.data;

  return (
    <Card>
      <CardHeader
        title="System status"
        description="Live checks against the fraud API."
        actions={
          <Button
            variant="ghost"
            size="sm"
            icon={<RotateCw size={14} />}
            loading={monitoring.isFetching}
            onClick={() => {
              api.refresh();
              void monitoring.refetch();
            }}
          >
            Refresh
          </Button>
        }
      />
      {monitoring.isError ? (
        <ErrorState compact error={monitoring.error} title="Monitoring status unavailable" onRetry={() => void monitoring.refetch()} />
      ) : (
        <CardBody flush>
          <ul className={styles.list}>
            <li className={styles.item}>
              <span className={styles.name}>API</span>
              {api.state === "checking" ? (
                <Skeleton width={90} height={22} />
              ) : (
                <Badge tone={api.state === "connected" ? "success" : api.state === "degraded" ? "warning" : "danger"} dot>
                  {api.state === "connected" ? "Healthy" : api.state === "degraded" ? "Degraded" : "Unreachable"}
                </Badge>
              )}
            </li>
            {(["model", "database", "reference_data"] as const).map((key) => (
              <li key={key} className={styles.item}>
                <span className={styles.name}>{key === "reference_data" ? "Drift reference data" : humanize(key)}</span>
                {health ? (
                  <Badge tone={componentTone(health[key].status)} dot>
                    {humanize(health[key].status)}
                  </Badge>
                ) : (
                  <Skeleton width={90} height={22} />
                )}
              </li>
            ))}
            <li className={styles.item}>
              <span className={styles.name}>Latest drift run</span>
              {health ? (
                health.latest_drift_run ? (
                  <>
                    <Badge tone={health.latest_drift_run.status === "completed" ? "info" : "danger"}>
                      {humanize(health.latest_drift_run.status)}
                    </Badge>
                    <span className={styles.meta}>{formatDateTime(health.latest_drift_run.completed_at)}</span>
                  </>
                ) : (
                  <span className={styles.meta}>No drift run yet</span>
                )
              ) : (
                <Skeleton width={120} height={22} />
              )}
            </li>
          </ul>
        </CardBody>
      )}
    </Card>
  );
}
