import MockAdapter from "axios-mock-adapter";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listAlerts, updateAlert } from "@/services/alerts";
import { getHealth } from "@/services/health";
import { getDriftReport, getMonitoringHealth, getPredictionSummary } from "@/services/monitoring";
import { listTransactions } from "@/services/transactions";
import { apiClient } from "./api-client";
import { apiConfig } from "./config";
import { ApiError } from "./errors";

let mock: MockAdapter;

beforeEach(() => {
  mock = new MockAdapter(apiClient);
});
afterEach(() => {
  mock.restore();
});

describe("api client", () => {
  it("defaults to the same-origin proxy with a timeout and JSON accept header", () => {
    expect(apiConfig.baseUrl).toBe("/api/backend");
    expect(apiClient.defaults.baseURL).toBe("/api/backend");
    expect(apiClient.defaults.timeout).toBe(15_000);
    expect(apiClient.defaults.withCredentials).toBe(false);
  });

  it("never sends an API key from the browser", async () => {
    mock.onGet("/health").reply((config) => {
      expect(config.headers?.["X-API-Key"]).toBeUndefined();
      expect(config.headers?.["x-api-key"]).toBeUndefined();
      return [200, { status: "healthy", model_loaded: true }];
    });
    await expect(getHealth()).resolves.toEqual({ status: "healthy", model_loaded: true });
  });

  it("normalises HTTP errors to ApiError", async () => {
    mock.onGet("/transactions").reply(503, { detail: "Database is unavailable." });
    const error = await listTransactions().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(503);
    expect((error as ApiError).message).toBe("Database is unavailable.");
  });

  it("normalises network failures", async () => {
    mock.onGet("/health").networkError();
    const error = (await getHealth().catch((e: unknown) => e)) as ApiError;
    expect(error.kind).toBe("network");
  });

  it("normalises timeouts", async () => {
    mock.onGet("/health").timeout();
    const error = (await getHealth().catch((e: unknown) => e)) as ApiError;
    expect(error.kind).toBe("timeout");
  });
});

describe("services", () => {
  it("passes pagination and filters as query params", async () => {
    mock.onGet("/alerts").reply((config) => {
      expect(config.params).toEqual({ skip: 20, limit: 20, status: "OPEN" });
      return [200, { items: [], total: 0, skip: 20, limit: 20 }];
    });
    await expect(listAlerts({ skip: 20, limit: 20, status: "OPEN" })).resolves.toMatchObject({ total: 0 });
  });

  it("PATCHes alert updates with only the given fields", async () => {
    mock.onPatch("/alerts/7").reply((config) => {
      expect(JSON.parse(config.data as string)).toEqual({ status: "UNDER_REVIEW" });
      return [200, { id: 7, status: "UNDER_REVIEW" }];
    });
    await expect(updateAlert(7, { status: "UNDER_REVIEW" })).resolves.toMatchObject({ id: 7 });
  });

  it("surfaces 409 conflicts from alert updates", async () => {
    mock.onPatch("/alerts/7").reply(409, { detail: "Alert 7 is RESOLVED; its status cannot change." });
    const error = (await updateAlert(7, { status: "OPEN" }).catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(409);
    expect(error.message).toContain("RESOLVED");
  });

  it("accepts the degraded monitoring-health body returned with 503", async () => {
    const degraded = { status: "degraded", model: { status: "down", detail: "not loaded" } };
    mock.onGet("/monitoring/health").reply(503, degraded);
    await expect(getMonitoringHealth()).resolves.toEqual(degraded);
  });

  it("still rejects other monitoring-health errors", async () => {
    mock.onGet("/monitoring/health").reply(500, { detail: "A database error occurred." });
    await expect(getMonitoringHealth()).rejects.toBeInstanceOf(ApiError);
  });

  it("returns null when no drift report exists yet (404)", async () => {
    mock.onGet("/monitoring/drift").reply(404, { detail: "No drift report found." });
    await expect(getDriftReport()).resolves.toBeNull();
  });

  it("propagates 404 for an explicit drift run id", async () => {
    mock.onGet("/monitoring/drift").reply(404, { detail: "Drift run x not found." });
    await expect(getDriftReport("x")).rejects.toMatchObject({ status: 404 });
  });

  it("sends the summary window", async () => {
    mock.onGet("/monitoring/predictions/summary").reply((config) => {
      expect(config.params).toEqual({ window: "7d" });
      return [200, { total_predictions: 0 }];
    });
    await getPredictionSummary("7d");
  });
});
