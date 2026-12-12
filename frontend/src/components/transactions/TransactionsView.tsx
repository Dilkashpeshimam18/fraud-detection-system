"use client";

import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { Card, CardHeader, DataTable, DecisionBadge, EmptyState, ErrorState, Pagination, TableSkeleton, type Column } from "@/components/ui";
import { useTransactions } from "@/hooks/use-transactions";
import { formatAmount, formatDateTime, formatNumber, formatProbability } from "@/lib/utils";
import type { TransactionRecord } from "@/types/transaction";

const PAGE_SIZE = 20;

const COLUMNS: Column<TransactionRecord>[] = [
  { key: "id", header: "ID", cell: (t) => <span className="mono">#{t.id}</span>, muted: true },
  { key: "created", header: "Received (UTC)", cell: (t) => formatDateTime(t.created_at) },
  { key: "amount", header: "Amount", cell: (t) => formatAmount(t.amount), align: "right", numeric: true },
  { key: "time", header: "Time offset (s)", cell: (t) => formatNumber(t.transaction_time), align: "right", numeric: true, muted: true },
  { key: "decision", header: "Decision", cell: (t) => (t.prediction ? <DecisionBadge decision={t.prediction.decision} /> : "Not scored") },
  {
    key: "probability",
    header: "Fraud probability",
    cell: (t) => formatProbability(t.prediction?.fraud_probability),
    align: "right",
    numeric: true,
  },
  { key: "model", header: "Model version", cell: (t) => t.prediction?.model_version ?? "—", muted: true },
];

export function TransactionsView() {
  const [skip, setSkip] = useState(0);
  const query = useTransactions({ skip, limit: PAGE_SIZE });

  return (
    <Card>
      <CardHeader
        title="Transaction history"
        description="Newest first. Amounts are shown as recorded; the source dataset does not specify a currency."
      />
      {query.isPending ? (
        <TableSkeleton columns={COLUMNS.length} label="Loading transactions" />
      ) : query.isError ? (
        <ErrorState error={query.error} title="Could not load transactions" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : query.data.total === 0 ? (
        <EmptyState
          icon={<ArrowLeftRight size={20} />}
          title="No transactions yet"
          description="Transactions appear here once they are scored through the prediction API."
        />
      ) : (
        <>
          <DataTable caption="Scored transactions" columns={COLUMNS} rows={query.data.items} rowKey={(t) => t.id} />
          <Pagination skip={query.data.skip} limit={query.data.limit} total={query.data.total} onChange={setSkip} disabled={query.isFetching} />
        </>
      )}
    </Card>
  );
}
