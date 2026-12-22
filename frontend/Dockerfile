# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# FraudGuard frontend - production image (Next.js standalone server)
#
# Stages: deps (npm ci) -> build (next build, output: "standalone") -> runtime.
# The runtime stage holds only the traced server files and static assets: no
# dev dependencies, no source, no .env files (see .dockerignore).
#
# Runtime configuration (server-side only, never sent to the browser):
#   BACKEND_API_URL   where the /api/backend proxy forwards (e.g. http://api:8000)
#   BACKEND_API_KEY   optional X-API-Key the proxy adds upstream
# Build-time (inlined into browser JS, so never a secret):
#   NEXT_PUBLIC_API_BASE_URL  default /api/backend (the same-origin proxy)
# ---------------------------------------------------------------------------
ARG NODE_VERSION=24.13.0

FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund


FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_API_BASE_URL=/api/backend
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p public && npm run build


FROM node:${NODE_VERSION}-alpine AS runtime
LABEL org.opencontainers.image.title="fraudguard-frontend" \
      org.opencontainers.image.description="FraudGuard dashboard (Next.js) for the fraud detection API"

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# Pick up Alpine security fixes released after the base image was built, then
# drop npm/npx/corepack/yarn: they are not needed to run the standalone server.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && addgroup -S -g 10001 app && adduser -S -u 10001 -G app -h /home/app app

WORKDIR /app
# Server files stay root-owned (read-only for the app user); only the Next.js
# cache directory is writable.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
RUN mkdir -p .next/cache && chown app:app .next/cache

USER app
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server.js"]
