import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getAuthConfig, type AuthConfig } from "./config";
import { authState } from "./state";

export interface Session {
  id: string;
  username: string;
  /** Absolute expiry in ms; sessions are not extended by activity. */
  expiresAt: number;
}

const production = process.env.NODE_ENV === "production";

/** `__Host-` makes browsers insist on Secure, Path=/ and no Domain (so no subdomain can set it). */
export const SESSION_COOKIE = production ? "__Host-fraudguard_session" : "fraudguard_session";

export const sessionCookieOptions = {
  httpOnly: true,
  secure: production,
  // Lax, not Strict, so links to the dashboard from mail or chat keep working.
  // State-changing requests additionally need a same-origin Origin header.
  sameSite: "lax",
  path: "/",
} as const;

function sign(payload: string, config: AuthConfig): Buffer {
  // Keyed on the credentials too: changing the user or password ends every session.
  const credentials = createHash("sha256").update(JSON.stringify([config.username, config.passwordHash])).digest("hex");
  return createHmac("sha256", config.sessionSecret).update(`${credentials}.${payload}`).digest();
}

export function createSessionToken(config: AuthConfig, now = Date.now()): string {
  const session: Session = {
    id: randomBytes(16).toString("base64url"),
    username: config.username,
    expiresAt: now + config.sessionSeconds * 1000,
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payload}.${sign(payload, config).toString("base64url")}`;
}

/** The session if the token is authentic, unexpired and not signed out; otherwise null. */
export function readSessionToken(
  token: string | undefined,
  config: AuthConfig | null = getAuthConfig(),
  now = Date.now(),
): Session | null {
  if (!token || !config) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = sign(payload, config);
  const provided = Buffer.from(signature, "base64url");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  // Authentic, so the payload is exactly what createSessionToken wrote.
  const session = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
  if (session.expiresAt <= now || authState.revoked.has(session.id)) return null;
  return session;
}

/** Make a signed-out token unusable even if a copy of the cookie was kept. */
export function revokeSession(session: Session, now = Date.now()): void {
  for (const [id, expiresAt] of authState.revoked) if (expiresAt <= now) authState.revoked.delete(id);
  authState.revoked.set(session.id, session.expiresAt);
}
