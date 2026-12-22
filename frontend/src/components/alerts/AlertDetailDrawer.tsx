"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Lock, SearchX } from "lucide-react";
import { AlertStatusBadge, Badge, Button, DecisionBadge, Drawer, DrawerSection, EmptyState, ErrorState, TableSkeleton } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { ProbabilityMeter } from "@/components/shared/ProbabilityMeter";
import { useAlert } from "@/hooks/use-alerts";
import { alertActions } from "@/lib/alerts";
import { ApiError } from "@/lib/errors";
import { formatAmount, formatDateTime, formatNumber } from "@/lib/utils";
import type { AlertRecord } from "@/types/alert";
import { AlertUpdateDialog, type AlertIntent } from "./AlertUpdateDialog";
import styles from "./Alerts.module.css";

/** Alert investigation panel: alert state, the prediction and transaction behind it, and allowed actions. */
export function AlertDetailDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const query = useAlert(id);
  const [intent, setIntent] = useState<AlertIntent | null>(null);
  const alert = query.data;
  const actions = alert ? alertActions(alert) : [];

  return (
    <>
      <Drawer
        open={id !== null}
        title={
          <>
            Alert #{id ?? ""} {alert && <AlertStatusBadge status={alert.status} />}
          </>
        }
        description="Raised automatically because the model predicted fraud for this transaction."
        onClose={onClose}
        footer={
          alert && actions.length > 0 ? (
            actions.map((action) => (
              <Button key={action.key} variant={action.tone} size="sm" onClick={() => setIntent(action.intent)}>
                {action.label}
              </Button>
            ))
          ) : alert ? (
            <span className={styles.final}>
              <Lock size={14} aria-hidden="true" /> Resolved alerts are final and cannot be changed.
            </span>
          ) : undefined
        }
      >
        {id !== null && <AlertDetail id={id} query={query} />}
      </Drawer>
      <AlertUpdateDialog alert={intent && alert ? alert : null} intent={intent ?? undefined} onClose={() => setIntent(null)} />
    </>
  );
}

function AlertDetail({ id, query }: { id: number; query: ReturnType<typeof useAlert> }) {
  if (query.isPending) return <TableSkeleton columns={2} rows={8} label="Loading alert" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState icon={<SearchX size={20} />} title={`Alert #${id} not found`} description="No fraud alert has this ID." />;
    }
    return <ErrorState error={query.error} title="Could not load the alert" onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  }
  const alert: AlertRecord = query.data;
  const prediction = alert.prediction;
  return (
    <>
      <DrawerSection title="Alert">
        <dl className={layout.dl}>
          <dt>Alert ID</dt>
          <dd className="mono">#{alert.id}</dd>
          <dt>Status</dt>
          <dd>
            <AlertStatusBadge status={alert.status} />
          </dd>
          <dt>Review</dt>
          <dd>{alert.is_reviewed ? <Badge tone="info">Reviewed</Badge> : <Badge>Pending review</Badge>}</dd>
          <dt>Raised</dt>
          <dd>{formatDateTime(alert.created_at)}</dd>
        </dl>
        <p className={layout.note}>
          The API stores only the current status and review flag. There is no review history, reviewer name or notes, and resolving an alert
          does not record whether the transaction was really fraud.
        </p>
      </DrawerSection>

      <DrawerSection title="Model prediction">
        <ProbabilityMeter probability={prediction.fraud_probability} threshold={prediction.threshold} />
        <dl className={layout.dl}>
          <dt>Predicted decision</dt>
          <dd>
            <DecisionBadge decision={prediction.decision} />
          </dd>
          <dt>Prediction ID</dt>
          <dd className="mono">#{prediction.id}</dd>
          <dt>Decision threshold</dt>
          <dd>{prediction.threshold}</dd>
          <dt>Model version</dt>
          <dd>
            <span className="mono">{prediction.model_name}</span> · {prediction.model_version}
          </dd>
          <dt>Scored</dt>
          <dd>{formatDateTime(prediction.created_at)}</dd>
        </dl>
      </DrawerSection>

      <DrawerSection title="Transaction">
        <dl className={layout.dl}>
          <dt>Transaction ID</dt>
          <dd className="mono">#{prediction.transaction.id}</dd>
          <dt>Amount</dt>
          <dd>{formatAmount(prediction.transaction.amount)}</dd>
          <dt>Time offset</dt>
          <dd>{formatNumber(prediction.transaction.transaction_time)} s</dd>
          <dt>Received</dt>
          <dd>{formatDateTime(prediction.transaction.created_at)}</dd>
        </dl>
        <Link className={styles.link} href={`/transactions?id=${prediction.transaction.id}`}>
          View transaction details <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </DrawerSection>
    </>
  );
}
