// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserRequest, PASSWORD, setupAuth, USERNAME, validToken } from "@/test/auth";

vi.mock("server-only", () => ({}));

const { POST: login } = await import("./login/route");
const { POST: logout } = await import("./logout/route");
const { MAX_FAILURES_PER_CLIENT } = await import("@/lib/server/auth/rate-limit");
const { readSessionToken } = await import("@/lib/server/auth/session");

const good = { username: USERNAME, password: PASSWORD };
const attempt = (body: unknown = good, headers: Record<string, string> = {}) =>
  login(browserRequest("/api/auth/login", { method: "POST", body, headers }));

beforeEach(() => {
  setupAuth();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/auth/login", () => {
  it("sets an HttpOnly, SameSite session cookie that expires with the session", async () => {
    const response = await attempt();
    const cookie = response.headers.get("set-cookie")!;

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\/;/);
    expect(cookie).toMatch(/Max-Age=3600/);
    expect(cookie).not.toMatch(/Domain/i);
    expect(readSessionToken(/=([^;]+)/.exec(cookie)![1])?.username).toBe(USERNAME);
  });

  it("uses a Secure __Host- cookie in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { SESSION_COOKIE, sessionCookieOptions } = await import("@/lib/server/auth/session");
    expect(SESSION_COOKIE).toBe("__Host-fraudguard_session");
    expect(sessionCookieOptions).toMatchObject({ secure: true, httpOnly: true, path: "/" });
  });

  it("answers a wrong username and a wrong password identically, without a cookie", async () => {
    const responses = [await attempt({ ...good, password: "wrong" }), await attempt({ ...good, username: "admin" })];
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ detail: "Incorrect username or password." });
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("locks out a client after repeated failures, even with the right password", async () => {
    for (let i = 0; i < MAX_FAILURES_PER_CLIENT; i++) expect((await attempt({ ...good, password: "x" })).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(blocked.headers.get("set-cookie")).toBeNull();
    expect((await attempt(good, { "x-forwarded-for": "198.51.100.7" })).status).toBe(200);
  });

  it("does not let parallel requests exceed the limit", async () => {
    const statuses = await Promise.all(Array.from({ length: 12 }, async () => (await attempt({ ...good, password: "x" })).status));
    expect(statuses.filter((status) => status === 401)).toHaveLength(MAX_FAILURES_PER_CLIENT);
    expect(statuses.filter((status) => status === 429)).toHaveLength(12 - MAX_FAILURES_PER_CLIENT);
  });

  it("rejects cross-site and non-JSON requests", async () => {
    expect((await attempt(good, { origin: "https://evil.example" })).status).toBe(403);
    expect((await attempt(good, { "content-type": "text/plain" })).status).toBe(400);
    expect((await attempt({ username: USERNAME })).status).toBe(400);
    expect((await attempt({ ...good, password: "x".repeat(10_000) })).status).toBe(400);
  });

  it("lets nobody in when sign-in is not configured", async () => {
    vi.stubEnv("DASHBOARD_PASSWORD_HASH", "");
    const response = await attempt({ username: "", password: "" });
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("never logs what was typed", async () => {
    await attempt({ username: "typed-user", password: "typed-secret" });
    const logged = JSON.stringify([vi.mocked(console.warn).mock.calls, vi.mocked(console.error).mock.calls]);
    expect(logged).not.toMatch(/typed-/);
  });
});

describe("POST /api/auth/logout", () => {
  it("clears the cookie and invalidates copies of the token", async () => {
    const token = validToken();
    const response = logout(browserRequest("/api/auth/logout", { method: "POST", token }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/fraudguard_session=;.*Max-Age=0/);
    expect(readSessionToken(token)).toBeNull();
  });

  it("cannot be triggered from another site", () => {
    const token = validToken();
    const response = logout(browserRequest("/api/auth/logout", { method: "POST", token, headers: { origin: "https://evil.example" } }));
    expect(response.status).toBe(403);
    expect(readSessionToken(token)).not.toBeNull();
  });

  it("succeeds without a session", () => {
    expect(logout(browserRequest("/api/auth/logout", { method: "POST" })).status).toBe(200);
  });
});
