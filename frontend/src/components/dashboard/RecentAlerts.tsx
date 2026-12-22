"use client";

import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { AlertStatusBadge, Badge, Card, CardHeader, DataTable, EmptyState, ErrorState, TableSkeleton, type Column } from "@/components/ui";
import { useRecentAlerts } from "@/hooks/use-overview";
import { formatDateTime } from "@/lib/utils";
import type { AlertRecord } from "@/types/alert";
import styles from "./Overview.module.css";

const COLUMNS: Column<AlertRecord>[] = [
  {
    key: "id",
    header: "Alert",
    cell: (a) => (
      <Link href={`/alerts?id=${a.id}`} aria-label={`Investigate alert ${a.id}`}>
        <span className="mono">#{a.id}</span>
      </Link>
    ),
  },
  { key: "status", header: "Status", cell: (a) => <AlertStatusBadge status={a.status} /> },
  { key: "transaction", header: "Transaction", cell: (a) => <span className="mono">#{a.prediction.transaction_id}</span>, muted: true },
  { key: "reviewed", header: "Review", cell: (a) => (a.is_reviewed ? <Badge tone="info">Reviewed</Badge> : <Badge>Pending</Badge>) },
  { key: "created", header: "Raised (UTC)", cell: (a) => formatDateTime(a.created_at), muted: true },
];

/** Read-only list; status changes happen in the alert center (/alerts), which enforces the lifecycle rules. */
export function RecentAlerts() {
  const query = useRecentAlerts();
  return (
    <Card>
      <CardHeader
        title="Recent fraud alerts"
        description={query.data ? `${query.data.total} alert${query.data.total === 1 ? "" : "s"} in total` : "Latest alerts raised by fraud predictions."}
        actions={
          <Link href="/alerts" className={styles.viewAll}>
            Review alerts <ArrowRight size={14} aria-hidden="true" />
          </Link>
        }
      />
      {query.isPending ? (
        <TableSkeleton columns={COLUMNS.length} rows={5} label="Loading recent alerts" />
      ) : query.isError ? (
        <ErrorState compact error={query.error} title="Could not load alerts" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : query.data.items.length === 0 ? (
        <EmptyState compact icon={<ShieldCheck size={20} />} title="No fraud alerts" description="Alerts are raised automatically when a transaction is predicted as fraud." />
      ) : (
        <DataTable caption="Recent fraud alerts" columns={COLUMNS} rows={query.data.items} rowKey={(a) => a.id} stackOnMobile />
      )}
    </Card>
  );
}
