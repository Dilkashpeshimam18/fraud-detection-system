import { describe, expect, it } from "vitest";
import { shouldRetry } from "./query-client";
import { ApiError } from "./errors";
import { cn, formatAmount, formatDateTime, formatPercent, formatProbability, formatRelativeTime, humanize, parseApiDate } from "./utils";

describe("formatters", () => {
  it("formats API datetimes in UTC", () => {
    expect(formatDateTime("2026-12-11T10:06:22.940139Z")).toContain("10:06:22");
    expect(formatDateTime("2026-12-11T10:06:22.940139Z")).toContain("UTC");
    expect(formatDateTime(null)).toBe("—");
    expect(parseApiDate("not a date")).toBeNull();
  });
  it("formats relative times", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    expect(formatRelativeTime("2026-12-11T11:59:30Z", now)).toBe("just now");
    expect(formatRelativeTime("2026-12-11T11:55:00Z", now)).toBe("5 min ago");
    expect(formatRelativeTime("2026-12-11T09:00:00Z", now)).toBe("3 h ago");
  });
  it("distinguishes probabilities (0-1) from percentages (0-100)", () => {
    expect(formatProbability(0.3451)).toBe("34.51%");
    expect(formatPercent(42.857)).toBe("42.9%");
    expect(formatProbability(null)).toBe("—");
    expect(formatPercent(Number.NaN)).toBe("—");
  });
  it("formats amounts without inventing a currency", () => {
    expect(formatAmount(1234.5)).toBe("1,234.50");
  });
  it("misc helpers", () => {
    expect(cn("a", false, null, "b")).toBe("a b");
    expect(humanize("UNDER_REVIEW")).toBe("Under review");
  });
});

describe("query retry policy", () => {
  it("retries transient failures only, at most twice", () => {
    expect(shouldRetry(0, new ApiError("network", "x"))).toBe(true);
    expect(shouldRetry(0, new ApiError("http", "x", { status: 503 }))).toBe(true);
    expect(shouldRetry(2, new ApiError("network", "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError("http", "x", { status: 404 }))).toBe(false);
    expect(shouldRetry(0, new ApiError("http", "x", { status: 422 }))).toBe(false);
    expect(shouldRetry(0, new Error("x"))).toBe(false);
  });
});
