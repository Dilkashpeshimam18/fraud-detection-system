"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeftRight, RotateCw, Search } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  DataTable,
  DecisionBadge,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Pagination,
  TableSkeleton,
  type Column,
} from "@/components/ui";
import { Segmented } from "@/components/ui/Segmented";
import { useDetailParam, parseRecordId } from "@/hooks/use-detail-param";
import { usePredictions } from "@/hooks/use-predictions";
import { useTransactions } from "@/hooks/use-transactions";
import { rowFromPrediction, rowFromTransaction, type TransactionRow } from "@/lib/transactions";
import { formatAmount, formatDateTime, formatNumber, formatProbability } from "@/lib/utils";
import type { Decision } from "@/types/prediction";
import { TransactionDetailDrawer } from "./TransactionDetailDrawer";
import styles from "./Transactions.module.css";

export const TRANSACTIONS_PAGE_SIZE = 20;

type DecisionFilter = Decision | "ALL";

const FILTERS = [
  { value: "ALL", label: "All" },
  { value: "FRAUD", label: "Predicted fraud" },
  { value: "LEGITIMATE", label: "Predicted legitimate" },
] as const satisfies readonly { value: DecisionFilter; label: string }[];

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC" });

export function TransactionsView() {
  const [filter, setFilter] = useState<DecisionFilter>("ALL");
  const [skip, setSkip] = useState(0);
  const [search, setSearch] = useState("");
  const [searchError, setSearchError] = useState<string | undefined>();
  const [detailId, openDetail, closeDetail] = useDetailParam("id");

  // Exactly one source is active: unfiltered transactions, or predictions with
  // the chosen decision (1:1 with transactions). Both are paginated server-side.
  const all = useTransactions({ skip, limit: TRANSACTIONS_PAGE_SIZE }, { enabled: filter === "ALL" });
  const filtered = usePredictions(
    { skip, limit: TRANSACTIONS_PAGE_SIZE, decision: filter === "ALL" ? undefined : filter },
    { enabled: filter !== "ALL" },
  );
  const query = filter === "ALL" ? all : filtered;
  const page = filter === "ALL" ? all.data : filtered.data;
  const rows: TransactionRow[] =
    filter === "ALL" ? (all.data?.items.map(rowFromTransaction) ?? []) : (filtered.data?.items.map(rowFromPrediction) ?? []);

  const columns: Column<TransactionRow>[] = [
    { key: "id", header: "Transaction", cell: (r) => <span className="mono">#{r.transactionId}</span>, muted: true },
    { key: "received", header: "Received (UTC)", cell: (r) => formatDateTime(r.receivedAt) },
    { key: "amount", header: "Amount", cell: (r) => formatAmount(r.amount), align: "right", numeric: true },
    {
      key: "decision",
      header: "Model decision",
      cell: (r) => (r.prediction ? <DecisionBadge decision={r.prediction.decision} /> : "—"),
    },
    {
      key: "probability",
      header: "Fraud probability",
      cell: (r) => formatProbability(r.prediction?.fraud_probability),
      align: "right",
      numeric: true,
    },
    { key: "status", header: "Prediction", cell: (r) => (r.prediction ? `Scored · v${r.prediction.model_version}` : "Not scored"), muted: true },
    {
      key: "actions",
      header: <span className="visually-hidden">Actions</span>,
      align: "right",
      cell: (r) => (
        <Button variant="secondary" size="sm" onClick={() => openDetail(r.transactionId)} aria-label={`View transaction ${r.transactionId}`}>
          View
        </Button>
      ),
    },
  ];

  const onSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = parseRecordId(search.trim().replace(/^#/, ""));
    if (id === null) {
      setSearchError("Enter a whole-number transaction ID.");
      return;
    }
    setSearchError(undefined);
    openDetail(id);
  };

  const updatedAt = query.dataUpdatedAt ? TIME.format(query.dataUpdatedAt) : null;

  return (
    <>
      <Card>
        <CardHeader
          title="Transactions"
          description="Every transaction scored through the API, newest first. Amounts are shown as recorded; the source data has no currency."
          actions={
            <Button
              variant="secondary"
              size="sm"
              icon={<RotateCw size={14} />}
              loading={query.isFetching && !query.isPending}
              onClick={() => void query.refetch()}
            >
              Refresh
            </Button>
          }
        />
        <div className={styles.toolbar}>
          <form className={styles.search} onSubmit={onSearch} role="search" aria-label="Find a transaction by ID">
            <Field label="Transaction ID" error={searchError} className={styles.searchField}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  inputMode="numeric"
                  placeholder="e.g. 42"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  monospace
                />
              )}
            </Field>
            <Button type="submit" variant="secondary" icon={<Search size={14} />}>
              Find
            </Button>
          </form>
          <div className={styles.filters}>
            <Segmented
              label="Filter by model decision"
              options={FILTERS}
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setSkip(0);
              }}
            />
          </div>
        </div>
        {query.isPending ? (
          <TableSkeleton columns={columns.length} label="Loading transactions" />
        ) : query.isError ? (
          <ErrorState error={query.error} title="Could not load transactions" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : !page || page.total === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight size={20} />}
            title={filter === "ALL" ? "No transactions yet" : `No ${filter === "FRAUD" ? "predicted fraud" : "predicted legitimate"} transactions`}
            description="Transactions appear here once they are scored through the prediction API."
          />
        ) : (
          <>
            <DataTable caption="Scored transactions" columns={columns} rows={rows} rowKey={(r) => r.transactionId} stackOnMobile />
            <Pagination skip={page.skip} limit={page.limit} total={page.total} onChange={setSkip} disabled={query.isFetching} />
          </>
        )}
        {updatedAt && (
          <p className={styles.updated} style={{ padding: "0 var(--space-5) var(--space-3)" }}>
            {formatNumber(page?.total)} matching · updated {updatedAt} UTC
          </p>
        )}
      </Card>
      <TransactionDetailDrawer id={detailId} onClose={closeDetail} />
    </>
  );
}
