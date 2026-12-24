import "server-only";

/**
 * In-memory auth state. Next.js bundles the proxy, pages and route handlers
 * separately, so module variables are not shared between them; globalThis is.
 * It is lost on restart and not shared between instances: on Vercel, where several
 * can run, limits and sign-outs are per instance (see README, "Sign-in").
 */
export interface Attempts {
  count: number;
  resetAt: number;
}

interface AuthState {
  /** Signed-out session id -> when the session would have expired (ms). */
  revoked: Map<string, number>;
  attempts: Map<string, Attempts>;
}

const KEY = Symbol.for("fraudguard.auth-state");
const holder = globalThis as unknown as Record<symbol, AuthState | undefined>;

export const authState: AuthState = (holder[KEY] ??= { revoked: new Map(), attempts: new Map() });
