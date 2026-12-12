import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn, formatNumber } from "@/lib/utils";
import { Button } from "./Button";
import styles from "./Table.module.css";

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "left" | "right";
  numeric?: boolean;
  muted?: boolean;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  caption: string;
}

/** Accessible, horizontally scrollable data table. Empty/loading states are handled by callers. */
export function DataTable<T>({ columns, rows, rowKey, caption }: DataTableProps<T>) {
  return (
    <div className={styles.wrapper}>
      <table className={styles.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={cn(column.align === "right" && styles.right)}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(column.align === "right" && styles.right, column.numeric && styles.numeric, column.muted && styles.muted)}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface PaginationProps {
  skip: number;
  limit: number;
  total: number;
  onChange: (skip: number) => void;
  disabled?: boolean;
}

/** Offset pagination matching the backend's skip/limit/total contract. */
export function Pagination({ skip, limit, total, onChange, disabled }: PaginationProps) {
  const first = total === 0 ? 0 : skip + 1;
  const last = Math.min(skip + limit, total);
  const hasPrevious = skip > 0;
  const hasNext = skip + limit < total;
  return (
    <nav className={styles.pagination} aria-label="Pagination">
      <span className="numeric">
        {formatNumber(first)}–{formatNumber(last)} of {formatNumber(total)}
      </span>
      <div className={styles.pageControls}>
        <Button
          variant="secondary"
          size="sm"
          icon={<ChevronLeft size={14} />}
          disabled={disabled || !hasPrevious}
          onClick={() => onChange(Math.max(0, skip - limit))}
        >
          Previous
        </Button>
        <Button variant="secondary" size="sm" disabled={disabled || !hasNext} onClick={() => onChange(skip + limit)}>
          Next
          <ChevronRight size={14} aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
