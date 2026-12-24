// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NAV_ITEMS } from "@/components/layout/navigation";
import { browserRequest, ORIGIN, setupAuth, validToken } from "@/test/auth";

vi.mock("server-only", () => ({}));

const { config, proxy } = await import("./proxy");
const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

beforeEach(setupAuth);
afterEach(() => vi.unstubAllEnvs());

describe("proxy", () => {
  it.each(["/", "/unknown", ...NAV_ITEMS.map((item) => item.href)])("sends signed-out visitors of %s to the login page", (path) => {
    const response = proxy(browserRequest(path));
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/login");
  });

  it("remembers the page to return to", () => {
    const location = proxy(browserRequest("/alerts?id=7")).headers.get("location");
    expect(location).toBe(`${ORIGIN}/login?next=${encodeURIComponent("/alerts?id=7")}`);
  });

  it("answers signed-out API calls with 401 instead of a redirect", () => {
    expect(proxy(browserRequest("/api/backend/alerts")).status).toBe(401);
    expect(proxy(browserRequest("/api/anything-new")).status).toBe(401);
  });

  it("lets valid sessions through but not expired ones", () => {
    expect(passes(proxy(browserRequest("/alerts", { token: validToken() })))).toBe(true);
    expect(passes(proxy(browserRequest("/alerts", { token: validToken(Date.now() - 61 * 60_000) })))).toBe(false);
  });

  it.each(["/login", "/healthz", "/api/auth/login", "/api/auth/logout"])("keeps %s public", (path) => {
    expect(passes(proxy(browserRequest(path)))).toBe(true);
  });

  it.each(["/login/x", "/healthz/x", "/api/auth", "/loginx"])("does not treat %s as public", (path) => {
    expect(passes(proxy(browserRequest(path)))).toBe(false);
  });

  it("skips only build assets", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test("/_next/static/chunks/a.js")).toBe(false);
    for (const path of ["/", "/dashboard", "/api/backend/alerts", "/favicon.icon", "/_next/data/x"]) expect(matcher.test(path)).toBe(true);
  });
});
