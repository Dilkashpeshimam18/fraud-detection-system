// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { buildUpstreamUrl, proxyToBackend } = await import("./backend-proxy");

const ENV = { BACKEND_API_URL: "http://api.internal:8080" };

function okFetch(body: unknown = { ok: true }, init: ResponseInit = {}) {
  return vi.fn<typeof fetch>(async () =>
    Response.json(body, { status: 200, headers: { "x-request-id": "req-1" }, ...init }),
  );
}

describe("buildUpstreamUrl", () => {
  it("targets /api/v1 under the configured base", () => {
    expect(buildUpstreamUrl("http://h:1", ["alerts", "3"], "?a=1")?.toString()).toBe("http://h:1/api/v1/alerts/3?a=1");
    expect(buildUpstreamUrl("http://h:1/", ["health"], "")?.toString()).toBe("http://h:1/api/v1/health");
  });
  it("rejects traversal and unexpected characters", () => {
    expect(buildUpstreamUrl("http://h", ["..", "metrics"], "")).toBeNull();
    expect(buildUpstreamUrl("http://h", ["a b"], "")).toBeNull();
    expect(buildUpstreamUrl("http://h", ["%2e%2e"], "")).toBeNull();
    expect(buildUpstreamUrl("http://h", [], "")).toBeNull();
  });
});

describe("proxyToBackend", () => {
  it("forwards GET requests with query string and passes the response through", async () => {
    const fetchImpl = okFetch({ items: [] });
    const response = await proxyToBackend(new Request("http://localhost/api/backend/alerts?status=OPEN&limit=1"), ["alerts"], ENV, fetchImpl);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [] });
    expect(response.headers.get("x-request-id")).toBe("req-1");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("http://api.internal:8080/api/v1/alerts?status=OPEN&limit=1");
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("x-api-key")).toBeNull();
  });

  it("injects the server-side API key and never forwards cookies or auth headers", async () => {
    const fetchImpl = okFetch();
    const request = new Request("http://localhost/api/backend/health", {
      headers: { cookie: "session=1", authorization: "Bearer x", "x-api-key": "from-browser", "x-correlation-id": "c-1" },
    });
    await proxyToBackend(request, ["health"], { ...ENV, BACKEND_API_KEY: "server-secret" }, fetchImpl);
    const headers = new Headers(fetchImpl.mock.calls[0]![1]?.headers);
    expect(headers.get("x-api-key")).toBe("server-secret");
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-correlation-id")).toBe("c-1");
  });

  it("forwards JSON bodies for writes", async () => {
    const fetchImpl = okFetch();
    const request = new Request("http://localhost/api/backend/alerts/4", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "UNDER_REVIEW" }),
    });
    await proxyToBackend(request, ["alerts", "4"], ENV, fetchImpl);
    const init = fetchImpl.mock.calls[0]![1]!;
    expect(init.method).toBe("PATCH");
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe('{"status":"UNDER_REVIEW"}');
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

  it("passes upstream error statuses through unchanged", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ detail: "Alert 9 not found." }, { status: 404 }));
    const response = await proxyToBackend(new Request("http://localhost/api/backend/alerts/9"), ["alerts", "9"], ENV, fetchImpl);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ detail: "Alert 9 not found." });
  });

  it("rejects invalid paths and methods without calling upstream", async () => {
    const fetchImpl = okFetch();
    expect((await proxyToBackend(new Request("http://localhost/x"), ["..", "metrics"], ENV, fetchImpl)).status).toBe(400);
    expect((await proxyToBackend(new Request("http://localhost/x", { method: "DELETE" }), ["alerts"], ENV, fetchImpl)).status).toBe(405);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports missing configuration", async () => {
    const response = await proxyToBackend(new Request("http://localhost/x"), ["health"], {}, okFetch());
    expect(response.status).toBe(500);
    expect((await response.json()).detail).toMatch(/BACKEND_API_URL/);
  });

  it("maps unreachable upstreams to 502 and timeouts to 504", async () => {
    const refused = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect((await proxyToBackend(new Request("http://localhost/x"), ["health"], ENV, refused)).status).toBe(502);
    const timeout = vi.fn<typeof fetch>(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const response = await proxyToBackend(new Request("http://localhost/x"), ["health"], ENV, timeout);
    expect(response.status).toBe(504);
    expect(await response.json()).toEqual({ detail: "The fraud API did not respond in time." });
  });
});
