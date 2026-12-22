/**
 * Minimal RFC 4180 CSV reader/writer (quoted fields, "" escapes, CRLF/LF).
 * Used for batch scoring uploads and result downloads; no dependency needed.
 */

export interface CsvParseResult {
  rows: string[][];
  /** Set when the text is not valid CSV (e.g. an unterminated quote). */
  error: string | null;
}

export function parseCsv(text: string): CsvParseResult {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // strip BOM

  while (i < input.length) {
    const char = input[i]!;
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }
    if (char === '"' && field === "") {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (char === "\r" && input[i + 1] === "\n") i += 1;
    } else {
      field += char;
    }
    i += 1;
  }
  if (inQuotes) return { rows: [], error: "The file has an unterminated quoted field." };
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Ignore fully blank lines (e.g. a trailing newline).
  return { rows: rows.filter((r) => !(r.length === 1 && r[0]!.trim() === "")), error: null };
}

/**
 * Text that a spreadsheet could execute as a formula is prefixed with "'"
 * (CSV injection). Plain numbers, including negative ones, are left as-is.
 */
export function sanitizeCsvText(value: string): string {
  if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(value)) return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function escapeCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? sanitizeCsvText(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  return [header, ...rows].map((r) => r.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
