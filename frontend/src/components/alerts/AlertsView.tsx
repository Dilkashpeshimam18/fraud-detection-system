"use client";

import { useState } from "react";
import { CheckCircle2, Eye, RotateCw, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  AlertStatusBadge,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Pagination,
  Select,
  StatCard,
  TableSkeleton,
  type Column,
} from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { Segmented } from "@/components/ui/Segmented";
import { useAlerts, useAlertStats } from "@/hooks/use-alerts";
import { useDetailParam } from "@/hooks/use-detail-param";
import { formatAmount, formatDateTime, formatNumber, formatProbability } from "@/lib/utils";
import type { AlertRecord, AlertStatus } from "@/types/alert";
import { AlertDetailDrawer } from "./AlertDetailDrawer";
import styles from "./Alerts.module.css";

export const ALERTS_PAGE_SIZE = 20;
type StatusFilter = AlertStatus | "ALL";
type ReviewFilter = "any" | "reviewed" | "unreviewed";

const FILTERS = [
  { value: "ALL", label: "All" },
  { value: "OPEN", label: "Open" },
  { value: "UNDER_REVIEW", label: "Under review" },
  { value: "RESOLVED", label: "Resolved" },
] as const satisfies readonly { value: StatusFilter; label: string }[];

const REVIEW_PARAM: Record<ReviewFilter, boolean | undefined> = { any: undefined, reviewed: true, unreviewed: false };

function AlertStatistics() {
  const { counts, failed } = useAlertStats();
  const value = (n: number | undefined) => formatNumber(n);
  const loading = (n: number | undefined) => n === undefined && !failed;
  const unavailable = (n: number | undefined) => (n === undefined && failed ? "Count could not be loaded." : null);
  return (
    <div className={styles.kpis} aria-label="Alert statistics">
      <StatCard label="Open" icon={<ShieldAlert size={14} />} tone="danger" value={value(counts.OPEN)} loading={loading(counts.OPEN)} unavailable={unavailable(counts.OPEN)} hint="Awaiting an analyst" />
      <StatCard label="Under review" icon={<Eye size={14} />} tone="warning" value={value(counts.UNDER_REVIEW)} loading={loading(counts.UNDER_REVIEW)} unavailable={unavailable(counts.UNDER_REVIEW)} hint="Being investigated" />
      <StatCard label="Resolved" icon={<CheckCircle2 size={14} />} tone="success" value={value(counts.RESOLVED)} loading={loading(counts.RESOLVED)} unavailable={unavailable(counts.RESOLVED)} hint="Closed; final" />
      <StatCard
        label="Not yet reviewed"
        icon={<ShieldCheck size={14} />}
        tone="primary"
        value={value(counts.unreviewed)}
        loading={loading(counts.unreviewed)}
        unavailable={unavailable(counts.unreviewed)}
        hint={counts.all === undefined ? "Across all alerts" : `Of ${formatNumber(counts.all)} alerts in total`}
      />
    </div>
  );
}

export function AlertsView() {
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [review, setReview] = useState<ReviewFilter>("any");
  const [skip, setSkip] = useState(0);
  const [detailId, openDetail, closeDetail] = useDetailParam("id");
  const query = useAlerts({
    skip,
    limit: ALERTS_PAGE_SIZE,
    status: filter === "ALL" ? undefined : filter,
    is_reviewed: REVIEW_PARAM[review],
  });

  const columns: Column<AlertRecord>[] = [
    { key: "id", header: "Alert", cell: (a) => <span className="mono">#{a.id}</span>, muted: true },
    { key: "created", header: "Raised (UTC)", cell: (a) => formatDateTime(a.created_at) },
    { key: "status", header: "Status", cell: (a) => <AlertStatusBadge status={a.status} /> },
    { key: "reviewed", header: "Review", cell: (a) => (a.is_reviewed ? <Badge tone="info">Reviewed</Badge> : <Badge>Pending</Badge>) },
    { key: "probability", header: "Fraud probability", cell: (a) => formatProbability(a.prediction.fraud_probability), align: "right", numeric: true },
    { key: "amount", header: "Amount", cell: (a) => formatAmount(a.prediction.transaction.amount), align: "right", numeric: true },
    { key: "transaction", header: "Transaction", cell: (a) => <span className="mono">#{a.prediction.transaction_id}</span>, muted: true },
    {
      key: "actions",
      header: <span className="visually-hidden">Actions</span>,
      align: "right",
      cell: (a) => (
        <Button variant={a.status === "RESOLVED" ? "ghost" : "secondary"} size="sm" onClick={() => openDetail(a.id)} aria-label={`Investigate alert ${a.id}`}>
          {a.status === "RESOLVED" ? "View" : "Investigate"}
        </Button>
      ),
    },
  ];

  const filterLabel = FILTERS.find((f) => f.value === filter)?.label.toLowerCase();

  return (
    <div className={layout.stack}>
      <AlertStatistics />
      <Card>
        <CardHeader
          title="Fraud alerts"
          description="One alert is raised for every transaction the model predicts as fraud. An alert is a prediction to investigate, not confirmed fraud."
          actions={
            <Button variant="secondary" size="sm" icon={<RotateCw size={14} />} loading={query.isFetching && !query.isPending} onClick={() => void query.refetch()}>
              Refresh
            </Button>
          }
        />
        <div className={styles.toolbar}>
          <Segmented
            label="Filter by status"
            options={FILTERS}
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setSkip(0);
            }}
          />
          <Field label="Review state" className={styles.reviewField}>
            {({ id }) => (
              <Select
                id={id}
                selectSize="sm"
                value={review}
                onChange={(event) => {
                  setReview(event.target.value as ReviewFilter);
                  setSkip(0);
                }}
              >
                <option value="any">Any</option>
                <option value="unreviewed">Not reviewed</option>
                <option value="reviewed">Reviewed</option>
              </Select>
            )}
          </Field>
        </div>
        {query.isPending ? (
          <TableSkeleton columns={columns.length} label="Loading alerts" />
        ) : query.isError ? (
          <ErrorState error={query.error} title="Could not load alerts" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : query.data.total === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={20} />}
            title={filter === "ALL" && review === "any" ? "No fraud alerts" : `No ${filter === "ALL" ? "" : `${filterLabel} `}alerts match these filters`}
            description="Alerts are created automatically when a scored transaction is predicted as fraud."
          />
        ) : (
          <>
            <DataTable caption="Fraud alerts" columns={columns} rows={query.data.items} rowKey={(a) => a.id} stackOnMobile />
            <Pagination skip={query.data.skip} limit={query.data.limit} total={query.data.total} onChange={setSkip} disabled={query.isFetching} />
          </>
        )}
      </Card>
      <AlertDetailDrawer id={detailId} onClose={closeDetail} />
    </div>
  );
}
