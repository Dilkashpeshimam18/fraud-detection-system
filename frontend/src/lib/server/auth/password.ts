import "server-only";
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * scrypt password hashes as `scrypt:N:r:p:<salt>:<key>` (base64url).
 * No `$` separators: Next.js would expand them inside .env files.
 */
const COST = { N: 32_768, r: 8, p: 3 };
const KEY_BYTES = 32;
export const MAX_PASSWORD_LENGTH = 1024;

interface ParsedHash {
  options: ScryptOptions;
  salt: Buffer;
  key: Buffer;
}

function derive(password: string, salt: Buffer, length: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, length, options, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

function options(N: number, r: number, p: number): ScryptOptions {
  return { N, r, p, maxmem: 256 * N * r };
}

/** Parse a stored hash; null when malformed or outside sane cost limits. */
export function parsePasswordHash(value: string): ParsedHash | null {
  const match = /^scrypt:(\d{1,6}):(\d{1,2}):(\d):([\w-]+):([\w-]+)$/.exec(value);
  if (!match) return null;
  const [N, r, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const salt = Buffer.from(match[4]!, "base64url");
  const key = Buffer.from(match[5]!, "base64url");
  const powerOfTwo = (N & (N - 1)) === 0;
  if (!powerOfTwo || N < 16_384 || N > 131_072 || r < 8 || r > 16 || p < 1) return null;
  if (salt.length < 16 || key.length < KEY_BYTES) return null;
  return { options: options(N, r, p), salt, key };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p } = COST;
  const key = await derive(password, salt, KEY_BYTES, options(N, r, p));
  return ["scrypt", N, r, p, salt.toString("base64url"), key.toString("base64url")].join(":");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  if (!parsed || password.length > MAX_PASSWORD_LENGTH) return false;
  const key = await derive(password, parsed.salt, parsed.key.length, parsed.options);
  return timingSafeEqual(key, parsed.key);
}
