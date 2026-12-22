/**
 * Liveness probe for the frontend container (Docker HEALTHCHECK / Compose).
 *
 * Reports only that the Next.js server is serving requests. It never calls the
 * fraud API, so a backend outage does not restart a healthy frontend; API health
 * is shown in the UI and checked by the API's own probe.
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ status: "ok" }, { headers: { "cache-control": "no-store" } });
}
