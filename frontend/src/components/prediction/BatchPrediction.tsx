"use client";

import { useId, useMemo, useState, type ChangeEvent, type DragEvent } from "react";
import { Download, FileUp, Play, RotateCcw, Square } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DecisionBadge,
  Pagination,
  type BadgeTone,
  type Column,
} from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { useBatchScoring } from "@/hooks/use-batch-scoring";
import {
  buildResultsCsv,
  CHUNK_SIZE,
  MAX_FILE_BYTES,
  MAX_ROWS,
  parseBatchCsv,
  REQUIRED_COLUMNS,
  summarize,
  validateFileMeta,
  type BatchFile,
  type BatchRowResult,
  type ParsedRow,
} from "@/lib/batch";
import { formatAmount, formatNumber, formatProbability } from "@/lib/utils";
import styles from "./Prediction.module.css";

const PREVIEW_ROWS = 10;
const RESULTS_PAGE = 25;

interface LoadedFile {
  name: string;
  size: number;
  parsed: BatchFile;
}

const STATUS_BADGE: Record<BatchRowResult["outcome"]["status"], { tone: BadgeTone; label: string }> = {
  scored: { tone: "success", label: "Scored" },
  invalid: { tone: "warning", label: "Invalid — not sent" },
  rejected: { tone: "danger", label: "Rejected by API" },
  unknown: { tone: "danger", label: "Outcome unknown" },
  not_submitted: { tone: "neutral", label: "Not submitted" },
};

function rowErrorText(row: ParsedRow): string {
  return row.errors.map((e) => (e.column ? `${e.column}: ${e.message}` : e.message)).join(" · ");
}

/** Read a File as text (FileReader keeps this working in every browser and in tests). */
function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsText(file);
  });
}

export function downloadCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function BatchPrediction() {
  const inputId = useId();
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [metaErrors, setMetaErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resultsSkip, setResultsSkip] = useState(0);
  const batch = useBatchScoring();

  const rows = file?.parsed.rows ?? [];
  const validRows = rows.filter((r) => r.input).length;
  const invalidRows = rows.length - validRows;
  const fileErrors = [...metaErrors, ...(file?.parsed.fileErrors ?? [])];
  const canSubmit = file !== null && fileErrors.length === 0 && validRows > 0 && (invalidRows === 0 || skipInvalid);
  const summary = useMemo(() => summarize(batch.state.results), [batch.state.results]);
  const running = batch.state.phase === "running";

  const load = async (picked: File | undefined) => {
    batch.reset();
    setResultsSkip(0);
    setSkipInvalid(false);
    if (!picked) return;
    const errors = validateFileMeta(picked);
    setMetaErrors(errors);
    if (errors.length) {
      setFile({ name: picked.name, size: picked.size, parsed: { fileErrors: [], ignoredColumns: [], rows: [] } });
      return;
    }
    try {
      setFile({ name: picked.name, size: picked.size, parsed: parseBatchCsv(await readText(picked)) });
    } catch {
      setMetaErrors(["The file could not be read."]);
    }
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    void load(event.target.files?.[0]);
    event.target.value = "";
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!running) void load(event.dataTransfer.files?.[0]);
  };

  const previewColumns: Column<ParsedRow>[] = [
    { key: "row", header: "Row", cell: (r) => r.rowNumber, numeric: true, muted: true },
    { key: "status", header: "Check", cell: (r) => (r.input ? <Badge tone="success">Valid</Badge> : <Badge tone="warning">Invalid</Badge>) },
    { key: "time", header: "Time", cell: (r) => (r.input ? formatNumber(r.input.Time) : "—"), align: "right", numeric: true },
    { key: "amount", header: "Amount", cell: (r) => (r.input ? formatAmount(r.input.Amount) : "—"), align: "right", numeric: true },
    { key: "v1", header: "V1", cell: (r) => r.input?.V1.toFixed(4) ?? "—", align: "right", numeric: true, muted: true },
    { key: "v14", header: "V14", cell: (r) => r.input?.V14.toFixed(4) ?? "—", align: "right", numeric: true, muted: true },
    { key: "errors", header: "Problems", cell: (r) => (r.errors.length ? <span className={styles.small}>{rowErrorText(r)}</span> : "—") },
  ];

  const resultColumns: Column<BatchRowResult>[] = [
    { key: "row", header: "Row", cell: (r) => r.rowNumber, numeric: true, muted: true },
    { key: "status", header: "Status", cell: (r) => <Badge tone={STATUS_BADGE[r.outcome.status].tone}>{STATUS_BADGE[r.outcome.status].label}</Badge> },
    { key: "decision", header: "Model decision", cell: (r) => (r.outcome.status === "scored" ? <DecisionBadge decision={r.outcome.result.decision} /> : "—") },
    {
      key: "probability",
      header: "Fraud probability",
      cell: (r) => (r.outcome.status === "scored" ? formatProbability(r.outcome.result.fraud_probability) : "—"),
      align: "right",
      numeric: true,
    },
    { key: "transaction", header: "Transaction", cell: (r) => (r.outcome.status === "scored" ? <span className="mono">#{r.outcome.result.transaction_id}</span> : "—"), muted: true },
    {
      key: "message",
      header: "Details",
      cell: (r) => {
        const o = r.outcome;
        const text =
          o.status === "invalid" ? rowErrorText({ rowNumber: r.rowNumber, input: null, errors: o.errors }) : o.status === "rejected" || o.status === "unknown" ? o.message : o.status === "scored" && o.result.fraud_alert_created ? "Alert raised" : "";
        return text ? <span className={styles.small}>{text}</span> : "—";
      },
    },
  ];

  const progress = batch.state.plannedChunks ? Math.round((100 * batch.state.sentChunks) / batch.state.plannedChunks) : 0;
  const showResults = batch.state.phase !== "idle";

  return (
    <div className={styles.stack}>
      <Card>
        <CardHeader
          title="Upload a CSV"
          description={`Header row with Time, Amount and V1–V28 (any order). Up to ${formatNumber(MAX_ROWS)} rows and ${MAX_FILE_BYTES / 1024 / 1024} MB; rows are sent ${CHUNK_SIZE} at a time.`}
        />
        <CardBody className={styles.stack}>
          <div
            className={styles.dropzone}
            data-active={dragging}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <FileUp size={22} aria-hidden="true" />
            <input id={inputId} className={styles.fileInput} type="file" accept=".csv,text/csv" onChange={onPick} disabled={running} />
            <label htmlFor={inputId} className={styles.fileLabel}>
              <span className={layout.note} style={{ display: "inline-flex" }}>
                {file ? `Selected: ${file.name} (${formatNumber(Math.ceil(file.size / 1024))} KB) — choose another file` : "Choose a CSV file or drop it here"}
              </span>
            </label>
            <span className={styles.small}>Required columns: {REQUIRED_COLUMNS.join(", ")}</span>
          </div>

          {fileErrors.length > 0 && (
            <ul className={styles.issues} role="alert" aria-label="File problems">
              {fileErrors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          )}

          {file && fileErrors.length === 0 && (
            <>
              <div className={styles.summary} aria-label="Validation summary">
                <div className={styles.summaryItem}>
                  <span className={styles.summaryLabel}>Rows in file</span>
                  <span className={styles.summaryValue}>{formatNumber(rows.length)}</span>
                </div>
                <div className={styles.summaryItem}>
                  <span className={styles.summaryLabel}>Valid rows</span>
                  <span className={styles.summaryValue}>{formatNumber(validRows)}</span>
                </div>
                <div className={styles.summaryItem}>
                  <span className={styles.summaryLabel}>Invalid rows</span>
                  <span className={styles.summaryValue}>{formatNumber(invalidRows)}</span>
                </div>
                <div className={styles.summaryItem}>
                  <span className={styles.summaryLabel}>Requests needed</span>
                  <span className={styles.summaryValue}>{formatNumber(Math.ceil(validRows / CHUNK_SIZE))}</span>
                </div>
              </div>
              {file.parsed.ignoredColumns.length > 0 && (
                <p className={layout.note}>
                  Not sent (not model inputs): {file.parsed.ignoredColumns.join(", ")}. A label column such as Class is never sent for scoring.
                </p>
              )}
              {invalidRows > 0 && (
                <div className={styles.stack}>
                  <div>
                    <h3 className={styles.legend} style={{ padding: 0 }}>
                      Row problems ({formatNumber(invalidRows)})
                    </h3>
                    <ul className={styles.issues} aria-label="Invalid rows">
                      {rows
                        .filter((r) => !r.input)
                        .slice(0, 50)
                        .map((r) => (
                          <li key={r.rowNumber}>
                            Row {r.rowNumber}: {rowErrorText(r)}
                          </li>
                        ))}
                      {invalidRows > 50 && <li>…and {formatNumber(invalidRows - 50)} more (all are listed in the results file).</li>}
                    </ul>
                  </div>
                  <Checkbox
                    label={`Score the ${formatNumber(validRows)} valid rows and leave the ${formatNumber(invalidRows)} invalid rows unsent (they are reported in the results)`}
                    checked={skipInvalid}
                    onChange={(event) => setSkipInvalid(event.target.checked)}
                    disabled={running || showResults}
                  />
                </div>
              )}
            </>
          )}
        </CardBody>
      </Card>

      {file && fileErrors.length === 0 && rows.length > 0 && (
        <Card>
          <CardHeader
            title="Preview"
            description={`First ${Math.min(PREVIEW_ROWS, rows.length)} of ${formatNumber(rows.length)} rows, as they will be sent.`}
            actions={
              batch.state.phase === "idle" ? (
                <Button icon={<Play size={14} />} disabled={!canSubmit} onClick={() => setConfirming(true)}>
                  Score {formatNumber(validRows)} rows
                </Button>
              ) : undefined
            }
          />
          <DataTable caption="Batch preview" columns={previewColumns} rows={rows.slice(0, PREVIEW_ROWS)} rowKey={(r) => r.rowNumber} stackOnMobile />
        </Card>
      )}

      {showResults && (
        <Card aria-live="polite">
          <CardHeader
            title="Results"
            description={
              running
                ? `Sending request ${Math.min(batch.state.sentChunks + 1, batch.state.plannedChunks)} of ${batch.state.plannedChunks}…`
                : batch.state.phase === "done"
                  ? "All requests answered."
                  : "Run stopped."
            }
            actions={
              <>
                {running && (
                  <Button variant="secondary" size="sm" icon={<Square size={14} />} onClick={batch.stop}>
                    Stop after this request
                  </Button>
                )}
                {!running && summary.notSubmitted > 0 && (
                  <Button size="sm" icon={<Play size={14} />} onClick={() => void batch.resume()}>
                    Submit {formatNumber(summary.notSubmitted)} unsent rows
                  </Button>
                )}
                {!running && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Download size={14} />}
                    onClick={() => downloadCsv(`${(file?.name ?? "batch").replace(/\.csv$/i, "")}-results.csv`, buildResultsCsv(batch.state.results))}
                  >
                    Download results CSV
                  </Button>
                )}
                {!running && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<RotateCcw size={14} />}
                    onClick={() => {
                      batch.reset();
                      setFile(null);
                      setMetaErrors([]);
                    }}
                  >
                    New upload
                  </Button>
                )}
              </>
            }
          />
          <CardBody className={styles.stack}>
            <div className={styles.progress}>
              <div className={styles.progressTrack} role="progressbar" aria-label="Batch progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                <div className={styles.progressFill} style={{ width: `${progress}%` }} />
              </div>
              <span className={styles.small}>
                {formatNumber(batch.state.sentChunks)} of {formatNumber(batch.state.plannedChunks)} requests answered
              </span>
            </div>
            {batch.state.stopReason && (
              <p className={layout.note} role="alert">
                {batch.state.stopReason}
              </p>
            )}
            <div className={styles.summary} aria-label="Batch results summary">
              {[
                ["Scored", summary.scored],
                ["Predicted fraud", summary.predictedFraud],
                ["Invalid (not sent)", summary.invalid],
                ["Rejected by API", summary.rejected],
                ["Outcome unknown", summary.unknown],
                ["Not submitted", summary.notSubmitted],
              ].map(([label, value]) => (
                <div key={label} className={styles.summaryItem}>
                  <span className={styles.summaryLabel}>{label}</span>
                  <span className={styles.summaryValue}>{formatNumber(value as number)}</span>
                </div>
              ))}
            </div>
            <p className={styles.small}>&quot;Predicted fraud&quot; is the model&apos;s decision, not confirmed fraud.</p>
          </CardBody>
          <DataTable
            caption="Batch results"
            columns={resultColumns}
            rows={batch.state.results.slice(resultsSkip, resultsSkip + RESULTS_PAGE)}
            rowKey={(r) => r.rowNumber}
            stackOnMobile
          />
          <Pagination skip={resultsSkip} limit={RESULTS_PAGE} total={batch.state.results.length} onChange={setResultsSkip} />
        </Card>
      )}

      <ConfirmDialog
        open={confirming}
        title={`Score and store ${formatNumber(validRows)} transactions?`}
        description={`Rows are sent in ${formatNumber(Math.ceil(validRows / CHUNK_SIZE))} request(s) of up to ${CHUNK_SIZE}. Each request is stored atomically: every transaction and prediction is saved, and an alert is raised for each predicted fraud.${invalidRows ? ` ${formatNumber(invalidRows)} invalid rows will not be sent.` : ""}`}
        confirmLabel="Start scoring"
        onConfirm={() => {
          setConfirming(false);
          void batch.start(rows);
        }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
