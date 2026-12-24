import type { NextConfig } from "next";

const production = process.env.NODE_ENV === "production";

/** The browser may only call this origin, plus the API's in direct mode (see README). */
function connectSources(): string {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ?? "";
  return /^https?:\/\//.test(apiBase) ? `'self' ${new URL(apiBase).origin}` : "'self'";
}

// 'unsafe-inline': Next.js injects inline bootstrap scripts and charts use inline styles.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src ${connectSources()}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Not in development: hot reloading needs eval, and localhost has no HTTPS.
  ...(production
    ? [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
      ]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
