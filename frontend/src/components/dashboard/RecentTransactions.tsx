"use client";

import Link from "next/link";
import { ArrowLeftRight, ArrowRight } from "lucide-react";
import { Card, CardHeader, DataTable, DecisionBadge, EmptyState, ErrorState, TableSkeleton, type Column } from "@/components/ui";
import { useRecentTransactions } from "@/hooks/use-overview";
import { formatAmount, formatDateTime, formatProbability } from "@/lib/utils";
import type { TransactionRecord } from "@/types/transaction";
import styles from "./Overview.module.css";

const COLUMNS: Column<TransactionRecord>[] = [
  {
    key: "id",
    header: "Transaction",
    cell: (t) => (
      <Link href={`/transactions?id=${t.id}`} aria-label={`View transaction ${t.id}`}>
        <span className="mono">#{t.id}</span>
      </Link>
    ),
  },
  { key: "amount", header: "Amount", cell: (t) => formatAmount(t.amount), align: "right", numeric: true },
  { key: "decision", header: "Decision", cell: (t) => (t.prediction ? <DecisionBadge decision={t.prediction.decision} /> : <span className={styles.muted}>Not scored</span>) },
  { key: "probability", header: "Fraud probability", cell: (t) => formatProbability(t.prediction?.fraud_probability), align: "right", numeric: true },
  { key: "created", header: "Received (UTC)", cell: (t) => formatDateTime(t.created_at), muted: true },
];

export function RecentTransactions() {
  const query = useRecentTransactions();
  return (
    <Card>
      <CardHeader
        title="Recent transactions"
        description="Latest scored transactions. Amounts are in the dataset's unspecified currency."
        actions={
          <Link href="/transactions" className={styles.viewAll}>
            View all <ArrowRight size={14} aria-hidden="true" />
          </Link>
        }
      />
      {query.isPending ? (
        <TableSkeleton columns={COLUMNS.length} rows={5} label="Loading recent transactions" />
      ) : query.isError ? (
        <ErrorState compact error={query.error} title="Could not load transactions" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : query.data.items.length === 0 ? (
        <EmptyState compact icon={<ArrowLeftRight size={20} />} title="No transactions yet" description="Scored transactions will appear here." />
      ) : (
        <DataTable caption="Recent transactions" columns={COLUMNS} rows={query.data.items} rowKey={(t) => t.id} stackOnMobile />
      )}
    </Card>
  );
}
