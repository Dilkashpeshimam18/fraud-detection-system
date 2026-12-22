"use client";

import { useState } from "react";
import Link from "next/link";
import { History } from "lucide-react";
import { AlertStatusBadge, Card, CardHeader, DataTable, DecisionBadge, EmptyState, ErrorState, Pagination, TableSkeleton, type Column } from "@/components/ui";
import { Segmented } from "@/components/ui/Segmented";
import { usePredictions } from "@/hooks/use-predictions";
import { formatDateTime, formatProbability } from "@/lib/utils";
import type { Decision, PredictionRecord } from "@/types/prediction";

export const HISTORY_PAGE_SIZE = 20;
type DecisionFilter = Decision | "ALL";

const FILTERS = [
  { value: "ALL", label: "All" },
  { value: "FRAUD", label: "Predicted fraud" },
  { value: "LEGITIMATE", label: "Predicted legitimate" },
] as const satisfies readonly { value: DecisionFilter; label: string }[];

const COLUMNS: Column<PredictionRecord>[] = [
  { key: "id", header: "Prediction", cell: (p) => <span className="mono">#{p.id}</span>, muted: true },
  { key: "created", header: "Scored (UTC)", cell: (p) => formatDateTime(p.created_at) },
  { key: "decision", header: "Model decision", cell: (p) => <DecisionBadge decision={p.decision} /> },
  { key: "probability", header: "Fraud probability", cell: (p) => formatProbability(p.fraud_probability), align: "right", numeric: true },
  { key: "threshold", header: "Threshold", cell: (p) => p.threshold, align: "right", numeric: true, muted: true },
  { key: "model", header: "Model version", cell: (p) => p.model_version, muted: true },
  { key: "alert", header: "Alert", cell: (p) => (p.alert ? <AlertStatusBadge status={p.alert.status} /> : "—") },
  {
    key: "transaction",
    header: "Transaction",
    align: "right",
    cell: (p) => (
      <Link href={`/transactions?id=${p.transaction_id}`} aria-label={`Open transaction ${p.transaction_id}`}>
        <span className="mono">#{p.transaction_id}</span>
      </Link>
    ),
  },
];

/** Stored predictions (GET /predictions), newest first, filtered and paginated server-side. */
export function PredictionHistory() {
  const [filter, setFilter] = useState<DecisionFilter>("ALL");
  const [skip, setSkip] = useState(0);
  const query = usePredictions({ skip, limit: HISTORY_PAGE_SIZE, decision: filter === "ALL" ? undefined : filter });
  return (
    <Card>
      <CardHeader
        title="Prediction history"
        description="Every stored model prediction, newest first."
        actions={
          <Segmented
            label="Filter by model decision"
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
        <TableSkeleton columns={COLUMNS.length} label="Loading predictions" />
      ) : query.isError ? (
        <ErrorState error={query.error} title="Could not load predictions" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : query.data.total === 0 ? (
        <EmptyState icon={<History size={20} />} title="No predictions match" description="Predictions appear here after transactions are scored." />
      ) : (
        <>
          <DataTable caption="Prediction history" columns={COLUMNS} rows={query.data.items} rowKey={(p) => p.id} stackOnMobile />
          <Pagination skip={query.data.skip} limit={query.data.limit} total={query.data.total} onChange={setSkip} disabled={query.isFetching} />
        </>
      )}
    </Card>
  );
}
