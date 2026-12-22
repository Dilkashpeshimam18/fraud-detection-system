import { describe, expect, it } from "vitest";
import { ApiError } from "./errors";
import {
  applyChunkResponse,
  buildResultsCsv,
  chunk,
  CHUNK_SIZE,
  isDefiniteRejection,
  MAX_ROWS,
  parseBatchCsv,
  summarize,
  validateFileMeta,
  type BatchRowResult,
} from "./batch";
import { parseCsv, sanitizeCsvText, toCsv } from "./csv";
import { csv, csvRow, predictionResponse } from "@/test/fixtures";

describe("CSV parsing", () => {
  it("handles quotes, escaped quotes, CRLF, BOM and blank trailing lines", () => {
    const { rows, error } = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n');
    expect(error).toBeNull();
    expect(rows).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });

  it("reports an unterminated quote", () => {
    expect(parseCsv('a\n"open').error).toMatch(/unterminated/);
  });

  it("writes CSV with escaping and neutralises spreadsheet formulas", () => {
    expect(sanitizeCsvText("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(sanitizeCsvText("-1.5")).toBe("-1.5");
    expect(sanitizeCsvText("@cmd")).toBe("'@cmd");
    expect(toCsv(["a", "b"], [["x,y", -2]])).toBe('a,b\r\n"x,y",-2\r\n');
  });
});

describe("file checks", () => {
  it("accepts a .csv within the size limit", () => {
    expect(validateFileMeta({ name: "batch.csv", size: 10, type: "text/csv" })).toEqual([]);
  });

  it("rejects other types, empty files and oversized files", () => {
    expect(validateFileMeta({ name: "batch.xlsx", size: 10, type: "application/vnd.openxmlformats" })).toContain("Choose a .csv file.");
    expect(validateFileMeta({ name: "batch.csv", size: 0, type: "text/csv" })).toContain("The file is empty.");
    expect(validateFileMeta({ name: "batch.csv", size: 6 * 1024 * 1024, type: "text/csv" })[0]).toMatch(/larger than 5 MB/);
  });
});

describe("batch CSV validation", () => {
  it("parses valid rows in any column order and ignores label columns", () => {
    const header = ["Amount", "Class", "Time", ...Array.from({ length: 28 }, (_, i) => `V${i + 1}`)];
    const row = [12.5, 1, 7, ...Array.from({ length: 28 }, () => 0.5)];
    const result = parseBatchCsv(csv([row], header));
    expect(result.fileErrors).toEqual([]);
    expect(result.ignoredColumns).toEqual(["Class"]);
    expect(result.rows[0]!.input).toMatchObject({ Amount: 12.5, Time: 7, V28: 0.5 });
    expect(result.rows[0]!.input).not.toHaveProperty("Class");
  });

  it("reports missing and duplicate required columns", () => {
    const header = ["Time", "Amount", "Amount", ...Array.from({ length: 27 }, (_, i) => `V${i + 1}`)];
    const result = parseBatchCsv(csv([], header));
    expect(result.fileErrors).toContain('Column "Amount" appears more than once.');
    expect(result.fileErrors.join(" ")).toMatch(/Missing required column: V28/);
    expect(result.rows).toEqual([]);
  });

  it("rejects a header without data and files over the row limit", () => {
    expect(parseBatchCsv(csv([])).fileErrors).toContain("The file has a header but no data rows.");
    const many = Array.from({ length: MAX_ROWS + 1 }, () => csvRow());
    expect(parseBatchCsv(csv(many)).fileErrors[0]).toMatch(/limit is 5000/);
  });

  it("keeps invalid rows with row-level errors instead of dropping them", () => {
    const missing = csvRow();
    missing[3] = "";
    const result = parseBatchCsv(csv([csvRow(10), csvRow(-5), csvRow("abc"), missing, [1, 2, 3]]));
    expect(result.rows).toHaveLength(5);
    expect(result.rows[0]!.input).not.toBeNull();
    expect(result.rows[1]!.errors).toEqual([{ column: "Amount", message: "Amount cannot be negative." }]);
    expect(result.rows[2]!.errors[0]).toEqual({ column: "Amount", message: '"abc" is not a number.' });
    expect(result.rows[3]!.errors).toContainEqual({ column: "V3", message: "Value is missing." });
    expect(result.rows[4]!.errors[0]!.message).toMatch(/Expected 30 values, found 3/);
    expect(result.rows.map((r) => r.rowNumber)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("chunking and failure classification", () => {
  it("splits rows into requests no larger than the API batch limit", () => {
    expect(CHUNK_SIZE).toBeLessThanOrEqual(1000);
    expect(chunk(Array.from({ length: 250 }, (_, i) => i), 100).map((c) => c.length)).toEqual([100, 100, 50]);
  });

  it("treats 4xx as a definite rejection and network/timeout/5xx as ambiguous", () => {
    expect(isDefiniteRejection(new ApiError("http", "bad", { status: 422 }))).toBe(true);
    expect(isDefiniteRejection(new ApiError("network", "down"))).toBe(false);
    expect(isDefiniteRejection(new ApiError("timeout", "slow"))).toBe(false);
    expect(isDefiniteRejection(new ApiError("http", "oops", { status: 500 }))).toBe(false);
    expect(isDefiniteRejection(new ApiError("timeout", "gateway", { status: 504 }))).toBe(false);
  });

  it("maps responses back to rows in order and refuses a mismatched response", () => {
    const rows = parseBatchCsv(csv([csvRow(1), csvRow(2)])).rows;
    const response = { predictions: [predictionResponse({ transaction_id: 1 }), predictionResponse({ transaction_id: 2 })], total_transactions: 2, fraud_count: 0 };
    const mapped = applyChunkResponse(rows, response);
    expect(mapped.map((r) => (r.outcome.status === "scored" ? r.outcome.result.transaction_id : null))).toEqual([1, 2]);
    expect(() => applyChunkResponse(rows, { ...response, predictions: [response.predictions[0]!] })).toThrow(/Expected 2 results/);
  });
});

describe("results", () => {
  const results: BatchRowResult[] = [
    { rowNumber: 1, input: null, outcome: { status: "scored", result: predictionResponse({ decision: "FRAUD", prediction: 1, fraud_probability: 0.9, fraud_alert_created: true }) } },
    { rowNumber: 2, input: null, outcome: { status: "invalid", errors: [{ column: "Amount", message: "=bad" }] } },
    { rowNumber: 3, input: null, outcome: { status: "rejected", message: "Some values are not valid." } },
    { rowNumber: 4, input: null, outcome: { status: "unknown", message: "Cannot reach the fraud API." } },
    { rowNumber: 5, input: null, outcome: { status: "not_submitted" } },
  ];

  it("summarises every outcome", () => {
    expect(summarize(results)).toEqual({ total: 5, scored: 1, predictedFraud: 1, invalid: 1, rejected: 1, unknown: 1, notSubmitted: 1 });
  });

  it("builds a downloadable CSV with one line per uploaded row", () => {
    const text = buildResultsCsv(results);
    const lines = text.trim().split("\r\n");
    expect(lines[0]).toBe("row_number,status,decision,fraud_probability,threshold,prediction_id,transaction_id,fraud_alert_created,Time,Amount,message");
    expect(lines).toHaveLength(6);
    expect(lines[1]).toBe("1,scored,FRAUD,0.9,0.345,200,100,true,,,");
    expect(lines[2]).toContain("invalid_row");
    expect(lines[2]).toContain("Amount: =bad");
    expect(lines[4]).toContain("outcome_unknown");
    expect(lines[5]).toContain("not_submitted");
  });
});
