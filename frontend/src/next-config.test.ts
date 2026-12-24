// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

async function headers(env: Record<string, string>): Promise<Map<string, string>> {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const { default: config } = await import("../next.config");
  const [rule] = await config.headers!();
  expect(rule!.source).toBe("/:path*");
  return new Map(rule!.headers.map((h) => [h.key, h.value]));
}

describe("security headers", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sends CSP and HSTS in production, allowing only same-origin calls", async () => {
    const result = await headers({ NODE_ENV: "production", NEXT_PUBLIC_API_BASE_URL: "/api/backend" });
    const csp = result.get("Content-Security-Policy")!.split("; ");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(result.get("Strict-Transport-Security")).toMatch(/^max-age=\d+$/);
    expect(result.get("X-Frame-Options")).toBe("DENY");
  });

  it("allows the API origin in direct mode", async () => {
    const result = await headers({ NODE_ENV: "production", NEXT_PUBLIC_API_BASE_URL: "https://api.example.com/api/v1" });
    expect(result.get("Content-Security-Policy")).toContain("connect-src 'self' https://api.example.com;");
  });

  it("omits CSP and HSTS in development", async () => {
    const result = await headers({ NODE_ENV: "development" });
    expect(result.has("Content-Security-Policy")).toBe(false);
    expect(result.has("Strict-Transport-Security")).toBe(false);
  });
});
