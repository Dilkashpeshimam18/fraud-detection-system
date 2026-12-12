"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import {
  AlertStatusBadge,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  ErrorState,
  Pagination,
  TableSkeleton,
  type Column,
} from "@/components/ui";
import { Segmented } from "@/components/ui/Segmented";
import { useAlerts } from "@/hooks/use-alerts";
import { formatAmount, formatDateTime, formatProbability } from "@/lib/utils";
import type { AlertRecord, AlertStatus } from "@/types/alert";
import { AlertUpdateDialog } from "./AlertUpdateDialog";

const PAGE_SIZE = 20;
type StatusFilter = AlertStatus | "ALL";

const FILTERS = [
  { value: "ALL", label: "All" },
  { value: "OPEN", label: "Open" },
  { value: "UNDER_REVIEW", label: "Under review" },
  { value: "RESOLVED", label: "Resolved" },
] as const satisfies readonly { value: StatusFilter; label: string }[];

export function AlertsView() {
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [skip, setSkip] = useState(0);
  const [editing, setEditing] = useState<AlertRecord | null>(null);
  const query = useAlerts({ skip, limit: PAGE_SIZE, status: filter === "ALL" ? undefined : filter });

  const columns: Column<AlertRecord>[] = [
    { key: "id", header: "Alert", cell: (a) => <span className="mono">#{a.id}</span>, muted: true },
    { key: "created", header: "Raised (UTC)", cell: (a) => formatDateTime(a.created_at) },
    { key: "status", header: "Status", cell: (a) => <AlertStatusBadge status={a.status} /> },
    { key: "reviewed", header: "Reviewed", cell: (a) => (a.is_reviewed ? <Badge tone="info">Reviewed</Badge> : <Badge>Pending</Badge>) },
    { key: "probability", header: "Fraud probability", cell: (a) => formatProbability(a.prediction.fraud_probability), align: "right", numeric: true },
    { key: "amount", header: "Amount", cell: (a) => formatAmount(a.prediction.transaction.amount), align: "right", numeric: true },
    { key: "transaction", header: "Transaction", cell: (a) => <span className="mono">#{a.prediction.transaction_id}</span>, muted: true },
    {
      key: "actions",
      header: <span className="visually-hidden">Actions</span>,
      align: "right",
      cell: (a) => (
        <Button variant="secondary" size="sm" disabled={a.status === "RESOLVED"} onClick={() => setEditing(a)} aria-label={`Update alert ${a.id}`}>
          {a.status === "RESOLVED" ? "Resolved" : "Update"}
        </Button>
      ),
    },
  ];

  return (
    <>
      <Card>
        <CardHeader
          title="Fraud alerts"
          description="An alert is raised for every transaction the model classifies as fraud."
          actions={
            <Segmented
              label="Filter by status"
              options={FILTERS}
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setSkip(0);
              }}
            />
          }
        />
        {query.isPending ? (
          <TableSkeleton columns={columns.length} label="Loading alerts" />
        ) : query.isError ? (
          <ErrorState error={query.error} title="Could not load alerts" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : query.data.total === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={20} />}
            title={filter === "ALL" ? "No fraud alerts" : `No ${FILTERS.find((f) => f.value === filter)?.label.toLowerCase()} alerts`}
            description="Alerts are created automatically when a scored transaction is classified as fraud."
          />
        ) : (
          <>
            <DataTable caption="Fraud alerts" columns={columns} rows={query.data.items} rowKey={(a) => a.id} />
            <Pagination skip={query.data.skip} limit={query.data.limit} total={query.data.total} onChange={setSkip} disabled={query.isFetching} />
          </>
        )}
      </Card>
      <AlertUpdateDialog alert={editing} onClose={() => setEditing(null)} />
    </>
  );
}
