import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getAuthConfig } from "@/lib/server/auth/config";
import { crossOriginError, isSameOrigin, jsonError } from "@/lib/server/auth/guard";
import { verifyPassword } from "@/lib/server/auth/password";
import { clearAttempts, clientAddress, reserveAttempt } from "@/lib/server/auth/rate-limit";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/server/auth/session";

export const dynamic = "force-dynamic";

const MAX_BODY_CHARS = 8192;

async function readCredentials(request: Request): Promise<{ username: string; password: string } | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_CHARS) return null;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return null;
    const { username, password } = JSON.parse(text) as Record<string, unknown>;
    return typeof username === "string" && typeof password === "string" ? { username, password } : null;
  } catch {
    return null;
  }
}

function sameText(a: string, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOrigin(request)) return crossOriginError();
  const config = getAuthConfig();
  if (!config) {
    console.error("Dashboard sign-in is unavailable: check the DASHBOARD_* variables.");
    return jsonError(503, "Sign-in is not configured on this server.");
  }
  const credentials = await readCredentials(request);
  if (!credentials) return jsonError(400, "Enter a username and password.");

  const client = clientAddress(request.headers);
  const waitSeconds = reserveAttempt(client);
  if (waitSeconds > 0) {
    const minutes = Math.ceil(waitSeconds / 60);
    return jsonError(429, `Too many sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, {
      "retry-after": String(waitSeconds),
    });
  }

  // Always hash, so response time does not reveal whether the username exists.
  const passwordOk = await verifyPassword(credentials.password, config.passwordHash);
  if (!sameText(credentials.username.trim(), config.username) || !passwordOk) {
    console.warn("Dashboard sign-in failed.");
    return jsonError(401, "Incorrect username or password.");
  }

  clearAttempts(client);
  const response = NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  response.cookies.set(SESSION_COOKIE, createSessionToken(config), {
    ...sessionCookieOptions,
    maxAge: config.sessionSeconds,
  });
  return response;
}
