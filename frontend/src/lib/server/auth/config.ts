import "server-only";
import { parsePasswordHash } from "./password";

/**
 * Dashboard sign-in settings, read from server-side variables at request time.
 * None may ever be renamed to NEXT_PUBLIC_*: those are compiled into browser code.
 */
export interface AuthEnv {
  NODE_ENV?: string;
  DASHBOARD_USERNAME?: string;
  DASHBOARD_PASSWORD_HASH?: string;
  DASHBOARD_SESSION_SECRET?: string;
  DASHBOARD_SESSION_MINUTES?: string;
  DASHBOARD_CLIENT_IP_HEADER?: string;
}

export interface AuthConfig {
  username: string;
  passwordHash: string;
  sessionSecret: string;
  sessionSeconds: number;
}

const DEFAULT_SESSION_MINUTES = 480;
const MAX_SESSION_MINUTES = 7 * 24 * 60;

/** The configuration, or null when anything is missing or invalid (nobody can sign in). */
export function getAuthConfig(env: AuthEnv = process.env as AuthEnv): AuthConfig | null {
  const username = env.DASHBOARD_USERNAME?.trim();
  const passwordHash = env.DASHBOARD_PASSWORD_HASH?.trim();
  const sessionSecret = env.DASHBOARD_SESSION_SECRET?.trim();
  const minutes = Number(env.DASHBOARD_SESSION_MINUTES?.trim() || DEFAULT_SESSION_MINUTES);
  if (!username || !passwordHash || !parsePasswordHash(passwordHash)) return null;
  if (!sessionSecret || sessionSecret.length < 32) return null;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_SESSION_MINUTES) return null;
  return { username, passwordHash, sessionSecret, sessionSeconds: minutes * 60 };
}
