// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserRequest, setupAuth, validToken } from "@/test/auth";

vi.mock("server-only", () => ({}));

const { GET, PATCH, POST } = await import("./route");
const { readSessionToken, revokeSession } = await import("@/lib/server/auth/session");

const upstream = vi.fn<typeof fetch>();
const ctx = (...path: string[]) => ({ params: Promise.resolve({ path }) });

beforeEach(() => {
  setupAuth();
  vi.stubEnv("BACKEND_API_URL", "http://api.internal:8000");
  vi.stubEnv("BACKEND_API_KEY", "server-key");
  upstream.mockReset().mockImplementation(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/api/backend", () => {
  it("refuses every method without a session and never contacts the API", async () => {
    const responses = [
      await GET(browserRequest("/api/backend/alerts"), ctx("alerts")),
      await POST(browserRequest("/api/backend/predict", { method: "POST", body: {} }), ctx("predict")),
      await PATCH(browserRequest("/api/backend/alerts/1", { method: "PATCH", body: {} }), ctx("alerts", "1")),
    ];
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.headers.get("x-session-required")).toBe("1");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses expired and signed-out sessions", async () => {
    const signedOut = validToken();
    revokeSession(readSessionToken(signedOut)!);
    for (const token of [validToken(Date.now() - 61 * 60_000), signedOut]) {
      expect((await GET(browserRequest("/api/backend/alerts", { token }), ctx("alerts"))).status).toBe(401);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards signed-in requests with the API key but not the session cookie", async () => {
    const response = await GET(browserRequest("/api/backend/alerts", { token: validToken() }), ctx("alerts"));
    expect(response.status).toBe(200);
    const headers = new Headers(upstream.mock.calls[0]![1]!.headers);
    expect(headers.get("x-api-key")).toBe("server-key");
    expect(headers.get("cookie")).toBeNull();
    expect(JSON.stringify([...response.headers]) + (await response.text())).not.toContain("server-key");
  });

  it("refuses signed-in writes that come from another site", async () => {
    const send = (headers: Record<string, string>) =>
      POST(browserRequest("/api/backend/predict", { method: "POST", token: validToken(), body: {}, headers }), ctx("predict"));
    expect((await send({ origin: "https://evil.example" })).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    expect((await send({})).status).toBe(200);
  });

  it("does not present the API's own 401 as an ended session", async () => {
    upstream.mockImplementation(async () => Response.json({ detail: "Missing or invalid API key." }, { status: 401, headers: { "x-session-required": "1" } }));
    const response = await GET(browserRequest("/api/backend/alerts", { token: validToken() }), ctx("alerts"));
    expect(response.status).toBe(401);
    expect(response.headers.get("x-session-required")).toBeNull();
  });
});
