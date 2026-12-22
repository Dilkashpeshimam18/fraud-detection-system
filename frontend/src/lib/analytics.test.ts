import { describe, expect, it } from "vitest";
import type { MonitoringHealth } from "@/types/monitoring";
import { buildActivitySeries, buildProbabilityBars, computeHistoricalKpis, deriveSystemHealth, driftOutcome } from "./analytics";

describe("computeHistoricalKpis", () => {
  it("derives the fraud detection rate from prediction totals", () => {
    const kpis = computeHistoricalKpis({ transactions: 120, fraudPredictions: 3, legitimatePredictions: 117, openAlerts: 2 });
    expect(kpis.scoredPredictions).toBe(120);
    expect(kpis.fraudDetectionRate).toBeCloseTo(2.5);
  });

  it("returns null (unavailable) when a total is missing, never a guess", () => {
    const kpis = computeHistoricalKpis({ transactions: 10, fraudPredictions: null, legitimatePredictions: 10, openAlerts: null });
    expect(kpis.scoredPredictions).toBeNull();
    expect(kpis.fraudDetectionRate).toBeNull();
    expect(kpis.openAlerts).toBeNull();
  });

  it("has no rate when no predictions exist (no division by zero)", () => {
    const kpis = computeHistoricalKpis({ transactions: 0, fraudPredictions: 0, legitimatePredictions: 0, openAlerts: 0 });
    expect(kpis.scoredPredictions).toBe(0);
    expect(kpis.fraudDetectionRate).toBeNull();
  });
});

describe("buildActivitySeries", () => {
  it("fills empty UTC days with zeros and keeps backend counts unchanged", () => {
    const series = buildActivitySeries({
      timeline_unit: "day",
      window: { label: "7d", start: "2026-12-05T15:00:00Z", end: "2026-12-12T15:00:00Z" },
      timeline: [
        { bucket_start: "2026-12-07T00:00:00Z", total: 5, fraud: 1, fraud_pct: 20 },
        { bucket_start: "2026-12-11T00:00:00Z", total: 7, fraud: 0, fraud_pct: 0 },
      ],
    });
    expect(series).toHaveLength(8); // 5 Dec (partial) .. 12 Dec (partial)
    expect(series[0]!.bucketStart).toBe("2026-12-05T00:00:00.000Z");
    expect(series.reduce((sum, p) => sum + p.total, 0)).toBe(12);
    expect(series.reduce((sum, p) => sum + p.fraud, 0)).toBe(1);
    const dec7 = series.find((p) => p.bucketStart.startsWith("2026-12-07"))!;
    expect(dec7).toMatchObject({ total: 5, fraud: 1, legitimate: 4, fraudPct: 20 });
    const dec8 = series.find((p) => p.bucketStart.startsWith("2026-12-08"))!;
    expect(dec8).toMatchObject({ total: 0, fraud: 0, legitimate: 0, fraudPct: null });
  });

  it("uses hourly buckets for short windows", () => {
    const series = buildActivitySeries({
      timeline_unit: "hour",
      window: { label: "24h", start: "2026-12-11T15:30:00Z", end: "2026-12-12T15:30:00Z" },
      timeline: [{ bucket_start: "2026-12-12T10:00:00Z", total: 2, fraud: 2, fraud_pct: 100 }],
    });
    expect(series).toHaveLength(25);
    expect(series.filter((p) => p.total > 0)).toHaveLength(1);
  });

  it("returns an empty series for an empty timeline only when the window is invalid", () => {
    expect(buildActivitySeries({ timeline_unit: "day", window: { label: "x", start: "bad", end: "bad" }, timeline: [] })).toEqual([]);
  });
});

describe("buildProbabilityBars", () => {
  it("centres bars on each bin", () => {
    const bars = buildProbabilityBars([{ lower: 0.3, upper: 0.4, count: 4, share: 0.5 }]);
    expect(bars[0]).toMatchObject({ mid: 0.35, label: "0.3–0.4", count: 4 });
  });
});

const HEALTHY: MonitoringHealth = {
  status: "healthy",
  model: { status: "up", detail: null },
  database: { status: "up", detail: null },
  reference_data: { status: "available", detail: null },
  drift_run_in_progress: false,
  latest_drift_run: { run_id: "r1", status: "completed", completed_at: "2026-12-11T13:48:16Z" },
};

function level(items: ReturnType<typeof deriveSystemHealth>, key: string) {
  return items.find((item) => item.key === key)!.level;
}

describe("deriveSystemHealth", () => {
  it("is healthy when every check passes", () => {
    const items = deriveSystemHealth({ api: "connected", apiModelLoaded: true, monitoring: HEALTHY, monitoringFailed: false });
    expect(items.map((i) => i.level)).toEqual(["healthy", "healthy", "healthy", "healthy"]);
  });

  it("does not mark the model healthy just because the API responds", () => {
    const items = deriveSystemHealth({ api: "connected", apiModelLoaded: true, monitoring: null, monitoringFailed: true });
    expect(level(items, "api")).toBe("healthy");
    expect(level(items, "model")).toBe("unknown");
    expect(level(items, "database")).toBe("unknown");
    expect(level(items, "drift")).toBe("unknown");
  });

  it("reports the degraded 503 body truthfully", () => {
    const degraded: MonitoringHealth = { ...HEALTHY, status: "degraded", model: { status: "down", detail: "Model is not loaded." }, database: { status: "down", detail: "DB down" } };
    const items = deriveSystemHealth({ api: "degraded", apiModelLoaded: false, monitoring: degraded, monitoringFailed: false });
    expect(level(items, "api")).toBe("degraded");
    expect(level(items, "model")).toBe("unavailable");
    expect(level(items, "database")).toBe("unavailable");
  });

  it("covers drift monitoring states", () => {
    const run = (monitoring: MonitoringHealth) => level(deriveSystemHealth({ api: "connected", apiModelLoaded: true, monitoring, monitoringFailed: false }), "drift");
    expect(run({ ...HEALTHY, reference_data: { status: "unavailable", detail: null } })).toBe("degraded");
    expect(run({ ...HEALTHY, latest_drift_run: null })).toBe("unknown");
    expect(run({ ...HEALTHY, latest_drift_run: { ...HEALTHY.latest_drift_run!, status: "failed" } })).toBe("degraded");
  });

  it("is unknown while checking and unavailable when disconnected", () => {
    expect(level(deriveSystemHealth({ api: "checking", apiModelLoaded: null, monitoring: null, monitoringFailed: false }), "api")).toBe("unknown");
    expect(level(deriveSystemHealth({ api: "disconnected", apiModelLoaded: null, monitoring: null, monitoringFailed: true }), "api")).toBe("unavailable");
  });

  it("extracts drift outcomes", () => {
    expect(driftOutcome(null)).toEqual({ data: null, prediction: null });
  });
});
