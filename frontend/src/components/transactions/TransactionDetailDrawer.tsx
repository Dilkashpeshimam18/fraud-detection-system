"use client";

import Link from "next/link";
import { ArrowUpRight, SearchX } from "lucide-react";
import { AlertStatusBadge, Badge, DecisionBadge, Drawer, DrawerSection, EmptyState, ErrorState, TableSkeleton } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { ProbabilityMeter } from "@/components/shared/ProbabilityMeter";
import { usePrediction } from "@/hooks/use-predictions";
import { useTransaction } from "@/hooks/use-transactions";
import { ApiError } from "@/lib/errors";
import { orderedFeatures } from "@/lib/transactions";
import { formatAmount, formatDateTime, formatNumber } from "@/lib/utils";
import styles from "./Transactions.module.css";

/** Details of one stored transaction: only fields the API returns, nothing inferred. */
export function TransactionDetailDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  return (
    <Drawer open={id !== null} title={`Transaction #${id ?? ""}`} description="Stored transaction, its model prediction and any fraud alert." onClose={onClose}>
      {id !== null && <TransactionDetail id={id} />}
    </Drawer>
  );
}

function TransactionDetail({ id }: { id: number }) {
  const query = useTransaction(id);
  const predictionId = query.data?.prediction?.id ?? null;
  // The alert is linked to the prediction, so it comes from GET /predictions/{id}.
  const predictionQuery = usePrediction(predictionId);

  if (query.isPending) return <TableSkeleton columns={2} rows={8} label="Loading transaction" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState icon={<SearchX size={20} />} title={`Transaction #${id} not found`} description="No stored transaction has this ID." />;
    }
    return <ErrorState error={query.error} title="Could not load the transaction" onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  }

  const transaction = query.data;
  const prediction = transaction.prediction;
  const alert = predictionQuery.data?.alert ?? null;
  return (
    <>
      <DrawerSection title="Transaction">
        <dl className={layout.dl}>
          <dt>Transaction ID</dt>
          <dd className="mono">#{transaction.id}</dd>
          <dt>Amount</dt>
          <dd>{formatAmount(transaction.amount)}</dd>
          <dt>Time offset</dt>
          <dd>{formatNumber(transaction.transaction_time)} s</dd>
          <dt>Received</dt>
          <dd>{formatDateTime(transaction.created_at)}</dd>
        </dl>
        <p className={styles.footnote}>
          The amount has no currency in the source data. Time is seconds since the first transaction of the source dataset, not a clock time.
        </p>
      </DrawerSection>

      <DrawerSection title="Model prediction">
        {!prediction ? (
          <p className={layout.note}>This transaction has no stored prediction.</p>
        ) : (
          <>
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
              <dt>Model</dt>
              <dd className="mono">{prediction.model_name}</dd>
              <dt>Model version</dt>
              <dd>{prediction.model_version}</dd>
              <dt>Scored</dt>
              <dd>{formatDateTime(prediction.created_at)}</dd>
            </dl>
            <p className={styles.footnote}>A model decision is a prediction, not a confirmed outcome.</p>
          </>
        )}
      </DrawerSection>

      {prediction && (
        <DrawerSection title="Fraud alert">
          {predictionQuery.isPending ? (
            <TableSkeleton columns={2} rows={2} label="Loading related alert" />
          ) : predictionQuery.isError ? (
            <ErrorState compact error={predictionQuery.error} title="Could not load the related alert" onRetry={() => void predictionQuery.refetch()} />
          ) : !alert ? (
            <p className={layout.note}>No alert: alerts are raised only for transactions predicted as fraud.</p>
          ) : (
            <>
              <dl className={layout.dl}>
                <dt>Alert ID</dt>
                <dd className="mono">#{alert.id}</dd>
                <dt>Status</dt>
                <dd>
                  <AlertStatusBadge status={alert.status} />
                </dd>
                <dt>Review</dt>
                <dd>{alert.is_reviewed ? <Badge tone="info">Reviewed</Badge> : <Badge>Pending</Badge>}</dd>
                <dt>Raised</dt>
                <dd>{formatDateTime(alert.created_at)}</dd>
              </dl>
              <Link className={styles.link} href={`/alerts?id=${alert.id}`}>
                Open in alert center <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            </>
          )}
        </DrawerSection>
      )}

      <DrawerSection title="Submitted features">
        <details className={styles.features}>
          <summary>Show the {orderedFeatures(transaction.transaction_data).length} values sent for scoring</summary>
          <dl className={styles.featureGrid}>
            {orderedFeatures(transaction.transaction_data).map(([name, value]) => (
              <div key={name} className={styles.feature}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.footnote}>V1–V28 are anonymised PCA components; they have no business meaning.</p>
        </details>
      </DrawerSection>
    </>
  );
}
