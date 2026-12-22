import { ApiError, toApiError } from "./errors";
import { MAX_BATCH_SIZE, PCA_FEATURES, transactionInputSchema } from "./validation/transaction";
import { parseCsv, toCsv } from "./csv";
import type { BatchPredictionResponse, PredictionResponse } from "@/types/prediction";
import type { TransactionInput } from "@/types/transaction";

/** Columns the API requires (TransactionInput). */
export const REQUIRED_COLUMNS = ["Time", "Amount", ...PCA_FEATURES] as const;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5_000;
/**
 * Rows per request. The API accepts up to MAX_BATCH_SIZE (1000), but scores
 * row by row: a 100-row request took ~31 s in the 2-CPU production container,
 * past the proxy's former 20 s budget. 25 rows (~8 s measured) stays well
 * inside the 90 s batch budget on slower hardware and gives finer progress.
 */
export const CHUNK_SIZE = Math.min(25, MAX_BATCH_SIZE);

export interface RowError {
  column: string | null;
  message: string;
}

export interface ParsedRow {
  /** 1-based data row number (the header is row 0), as shown to the user. */
  rowNumber: number;
  input: TransactionInput | null;
  errors: RowError[];
}

export interface BatchFile {
  fileErrors: string[];
  /** Columns in the file that are not sent (e.g. Class, the label in the source dataset). */
  ignoredColumns: string[];
  rows: ParsedRow[];
}

/** File-level checks that need no parsing: extension/type and size. */
export function validateFileMeta(file: { name: string; size: number; type: string }): string[] {
  const errors: string[] = [];
  const csvType = file.type === "" || ["text/csv", "application/vnd.ms-excel", "text/plain", "application/csv"].includes(file.type);
  if (!/\.csv$/i.test(file.name) || !csvType) errors.push("Choose a .csv file.");
  if (file.size === 0) errors.push("The file is empty.");
  if (file.size > MAX_FILE_BYTES) errors.push(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  return errors;
}

/** Parse and validate a CSV upload. Invalid rows are kept and reported, never dropped. */
export function parseBatchCsv(text: string): BatchFile {
  const { rows, error } = parseCsv(text);
  if (error) return { fileErrors: [error], ignoredColumns: [], rows: [] };
  if (rows.length === 0) return { fileErrors: ["The file has no header row."], ignoredColumns: [], rows: [] };

  const header = rows[0]!.map((h) => h.trim());
  const fileErrors: string[] = [];
  const canonical = new Map<string, string>(REQUIRED_COLUMNS.map((c) => [c.toLowerCase(), c]));
  const index = new Map<string, number>();
  const ignoredColumns: string[] = [];
  header.forEach((name, i) => {
    const column = canonical.get(name.toLowerCase());
    if (!column) {
      ignoredColumns.push(name || `(unnamed column ${i + 1})`);
    } else if (index.has(column)) {
      fileErrors.push(`Column "${column}" appears more than once.`);
    } else {
      index.set(column, i);
    }
  });
  const missing = REQUIRED_COLUMNS.filter((c) => !index.has(c));
  if (missing.length) fileErrors.push(`Missing required column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`);

  const dataRows = rows.slice(1);
  if (dataRows.length === 0) fileErrors.push("The file has a header but no data rows.");
  if (dataRows.length > MAX_ROWS) fileErrors.push(`The file has ${dataRows.length} rows; the limit is ${MAX_ROWS}.`);
  if (fileErrors.length) return { fileErrors, ignoredColumns, rows: [] };

  const parsed = dataRows.map((cells, i): ParsedRow => {
    const rowNumber = i + 1;
    const errors: RowError[] = [];
    if (cells.length !== header.length) {
      errors.push({ column: null, message: `Expected ${header.length} values, found ${cells.length}.` });
    }
    const values: Record<string, number> = {};
    for (const column of REQUIRED_COLUMNS) {
      const raw = (cells[index.get(column)!] ?? "").trim();
      if (raw === "") {
        errors.push({ column, message: "Value is missing." });
        continue;
      }
      // Number("") and Number(" ") are 0, so emptiness is checked first; "1e3" is allowed.
      const value = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(raw) ? Number(raw) : Number.NaN;
      if (!Number.isFinite(value)) {
        errors.push({ column, message: `"${raw.slice(0, 24)}" is not a number.` });
        continue;
      }
      values[column] = value;
    }
    if (errors.length === 0) {
      const result = transactionInputSchema.safeParse(values);
      if (!result.success) {
        for (const issue of result.error.issues) errors.push({ column: String(issue.path[0] ?? "") || null, message: issue.message });
      } else {
        return { rowNumber, input: result.data, errors };
      }
    }
    return { rowNumber, input: null, errors };
  });
  return { fileErrors, ignoredColumns, rows: parsed };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * A rejected request (4xx) definitely stored nothing: the API validates before
 * scoring and persists each batch atomically. Network errors, timeouts and 5xx
 * are ambiguous: the server may have stored the batch before the response was
 * lost, so such a chunk must never be resubmitted automatically.
 */
export function isDefiniteRejection(error: unknown): boolean {
  const apiError = toApiError(error);
  return apiError.kind === "http" && apiError.isClientError;
}

export type RowOutcome =
  | { status: "scored"; result: PredictionResponse }
  | { status: "invalid"; errors: RowError[] }
  | { status: "rejected"; message: string }
  | { status: "unknown"; message: string }
  | { status: "not_submitted" };

export interface BatchRowResult {
  rowNumber: number;
  input: TransactionInput | null;
  outcome: RowOutcome;
}

/** Map one chunk's response back to its rows; the API returns predictions in input order. */
export function applyChunkResponse(rows: ParsedRow[], response: BatchPredictionResponse): BatchRowResult[] {
  if (response.predictions.length !== rows.length) {
    throw new ApiError("unknown", `Expected ${rows.length} results, received ${response.predictions.length}.`);
  }
  return rows.map((row, i) => ({ rowNumber: row.rowNumber, input: row.input, outcome: { status: "scored", result: response.predictions[i]! } }));
}

export interface BatchSummary {
  total: number;
  scored: number;
  predictedFraud: number;
  invalid: number;
  rejected: number;
  unknown: number;
  notSubmitted: number;
}

export function summarize(results: BatchRowResult[]): BatchSummary {
  const summary: BatchSummary = { total: results.length, scored: 0, predictedFraud: 0, invalid: 0, rejected: 0, unknown: 0, notSubmitted: 0 };
  for (const r of results) {
    const o = r.outcome;
    if (o.status === "scored") {
      summary.scored += 1;
      if (o.result.decision === "FRAUD") summary.predictedFraud += 1;
    } else if (o.status === "invalid") summary.invalid += 1;
    else if (o.status === "rejected") summary.rejected += 1;
    else if (o.status === "unknown") summary.unknown += 1;
    else summary.notSubmitted += 1;
  }
  return summary;
}

export const RESULT_COLUMNS = [
  "row_number",
  "status",
  "decision",
  "fraud_probability",
  "threshold",
  "prediction_id",
  "transaction_id",
  "fraud_alert_created",
  "Time",
  "Amount",
  "message",
] as const;

const STATUS_TEXT: Record<RowOutcome["status"], string> = {
  scored: "scored",
  invalid: "invalid_row",
  rejected: "rejected_by_api",
  unknown: "outcome_unknown",
  not_submitted: "not_submitted",
};

/** Results CSV: one line per uploaded row, including rows that were not scored. */
export function buildResultsCsv(results: BatchRowResult[]): string {
  const lines = results.map((r) => {
    const o = r.outcome;
    const scored = o.status === "scored" ? o.result : null;
    const message =
      o.status === "invalid"
        ? o.errors.map((e) => (e.column ? `${e.column}: ${e.message}` : e.message)).join("; ")
        : o.status === "rejected" || o.status === "unknown"
          ? o.message
          : "";
    return [
      r.rowNumber,
      STATUS_TEXT[o.status],
      scored?.decision ?? "",
      scored?.fraud_probability ?? "",
      scored?.threshold ?? "",
      scored?.prediction_id ?? "",
      scored?.transaction_id ?? "",
      scored ? scored.fraud_alert_created : "",
      r.input?.Time ?? "",
      r.input?.Amount ?? "",
      message,
    ];
  });
  return toCsv([...RESULT_COLUMNS], lines);
}
