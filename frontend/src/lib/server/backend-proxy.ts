import "server-only";

/**
 * Same-origin proxy from the browser to the fraud API.
 *
 * The route handler (app/api/backend) requires a signed-in session before calling this.
 *
 * Why: the API has CORS disabled by default, and in production it requires an
 * X-API-Key header. Forwarding server-side keeps the key out
 * of the browser bundle and avoids any CORS configuration on the backend.
 *
 * Only `/api/v1/<path>` is reachable (never /metrics, /docs or other hosts), with
 * a strict path-segment allow-list, a method allow-list and an upstream timeout.
 */

export const UPSTREAM_TIMEOUT_MS = 20_000;
/**
 * Batch scoring runs the model row by row (~0.3 s per row measured on limited
 * CPU), so POST predict/batch gets a longer budget.
 * The browser's own batch timeout (services/predictions.ts) is set above this.
 */
export const BATCH_UPSTREAM_TIMEOUT_MS = 90_000;

export function upstreamTimeoutMs(method: string, segments: readonly string[]): number {
  return method === "POST" && segments.length === 2 && segments[0] === "predict" && segments[1] === "batch"
    ? BATCH_UPSTREAM_TIMEOUT_MS
    : UPSTREAM_TIMEOUT_MS;
}
// PUT is not forwarded: its only API use is writing ground-truth labels, which
// must come from trusted integrations with the API key, not the shared dashboard.
const ALLOWED_METHODS = new Set(["GET", "POST", "PATCH"]);
const SEGMENT = /^[A-Za-z0-9_.-]+$/;
const FORWARDED_REQUEST_HEADERS = ["accept", "content-type", "x-correlation-id"] as const;
const FORWARDED_RESPONSE_HEADERS = ["content-type", "x-request-id", "x-correlation-id"] as const;

export interface ProxyEnv {
  BACKEND_API_URL?: string;
  BACKEND_API_KEY?: string;
}

function json(status: number, detail: string): Response {
  return Response.json({ detail }, { status, headers: { "cache-control": "no-store" } });
}

export function buildUpstreamUrl(baseUrl: string, segments: string[], search: string): URL | null {
  if (segments.length === 0 || segments.some((s) => !SEGMENT.test(s) || s === "." || s === "..")) {
    return null;
  }
  const base = new URL(baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  const url = new URL(`api/v1/${segments.map(encodeURIComponent).join("/")}`, base);
  url.search = search;
  return url;
}

export async function proxyToBackend(
  request: Request,
  segments: string[],
  env: ProxyEnv = process.env as ProxyEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (!ALLOWED_METHODS.has(request.method)) {
    return json(405, "Method not allowed.");
  }
  const baseUrl = env.BACKEND_API_URL?.trim();
  if (!baseUrl) {
    return json(500, "BACKEND_API_URL is not configured on the frontend server.");
  }
  let upstream: URL | null;
  try {
    upstream = buildUpstreamUrl(baseUrl, segments, new URL(request.url).search);
  } catch {
    return json(500, "BACKEND_API_URL is not a valid URL.");
  }
  if (!upstream) {
    return json(400, "Invalid API path.");
  }

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const apiKey = env.BACKEND_API_KEY?.trim();
  if (apiKey) headers.set("x-api-key", apiKey);

  const hasBody = request.method !== "GET";
  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchImpl(upstream, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(upstreamTimeoutMs(request.method, segments)),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return timedOut ? json(504, "The fraud API did not respond in time.") : json(502, "The fraud API is unreachable.");
  }

  const responseHeaders = new Headers({ "cache-control": "no-store" });
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstreamResponse.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  return new Response(upstreamResponse.body, { status: upstreamResponse.status, headers: responseHeaders });
}
