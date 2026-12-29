FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

FROM base AS deps
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
# pnpm applies these on install; the lockfile records their hashes.
COPY patches ./patches
COPY apps/web/package.json ./apps/web/
COPY packages/auth/package.json ./packages/auth/
COPY packages/shared/package.json ./packages/shared/
COPY packages/mascots/package.json ./packages/mascots/
COPY packages/math/package.json ./packages/math/
COPY packages/tsconfig/package.json ./packages/tsconfig/
COPY packages/frontend/design-system/web/package.json ./packages/frontend/design-system/web/
COPY packages/frontend/core/package.json ./packages/frontend/core/
COPY packages/frontend/consumer/package.json ./packages/frontend/consumer/
COPY packages/frontend/api-client/package.json ./packages/frontend/api-client/
COPY packages/frontend/web/package.json ./packages/frontend/web/
COPY packages/translations/package.json ./packages/translations/
RUN pnpm install --frozen-lockfile --filter @oppenheimer/web...

FROM base AS builder
WORKDIR /app
COPY --from=deps /app ./
COPY . .
# Where /about sends people: the landing page's address (apps/landing). Empty,
# it opens the console.
ARG VITE_LANDING_URL=""
ENV VITE_LANDING_URL=$VITE_LANDING_URL
# Error reporting (Sentry), baked into the bundle at build time like every
# VITE_ value: public by nature. All empty, the console reports nothing and
# never downloads the SDK. The release is the commit the deploy builds, the
# same one the API reports under (deploy/dev/compose.yml's SENTRY_RELEASE).
ARG VITE_SENTRY_DSN=""
ARG VITE_SENTRY_ENVIRONMENT=""
ARG VITE_SENTRY_RELEASE=""
ARG VITE_SENTRY_TRACES_SAMPLE_RATE="0"
# Where the build uploads its hidden source maps. Not secret; the token is.
ARG SENTRY_ORG=""
ARG SENTRY_WEB_PROJECT=""
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN \
    VITE_SENTRY_ENVIRONMENT=$VITE_SENTRY_ENVIRONMENT \
    VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE \
    VITE_SENTRY_TRACES_SAMPLE_RATE=$VITE_SENTRY_TRACES_SAMPLE_RATE \
    SENTRY_ORG=$SENTRY_ORG \
    SENTRY_WEB_PROJECT=$SENTRY_WEB_PROJECT
# The upload token is a BuildKit secret, never an ARG: an ARG stays in the
# image's history. Absent, the build makes no source maps and uploads nothing.
RUN --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" \
    pnpm --filter @oppenheimer/web... build

FROM nginx:alpine AS runner
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
# Precompress every text asset once, at level 9, so `gzip_static` can serve a
# ready-made .gz instead of compressing the same bytes on every request. woff2
# is already compressed and is deliberately skipped.
RUN find /usr/share/nginx/html -type f \
      \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.json' \
         -o -name '*.html' -o -name '*.txt' \) \
      -exec sh -c 'gzip -9c "$1" > "$1.gz"' _ {} \;
ENV API_UPSTREAM=api:3001
# Who nginx asks for API_UPSTREAM's addresses: Docker's embedded DNS, which
# every user-defined network has. Set it where the image runs outside one.
ENV NGINX_RESOLVER=127.0.0.11
# Origins the Content-Security-Policy in nginx.conf admits beyond 'self'.
# CSP_CONNECT_ORIGINS (`connect-src`) defaults to the PostHog EU endpoints,
# matching VITE_POSTHOG_HOST's default, and Sentry's ingestion hosts
# (sentry.io's US and EU regions), where the console posts its error reports
# when VITE_SENTRY_DSN is set; widen it when the analytics project is in
# another region, Sentry is self-hosted, or VITE_API_URL points the app at a
# different origin. CSP_SCRIPT_ORIGINS (`script-src`) is only PostHog's assets
# host, where its SDK loads its extensions from.
ENV CSP_CONNECT_ORIGINS="https://eu.i.posthog.com https://eu-assets.i.posthog.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io"
ENV CSP_SCRIPT_ORIGINS="https://eu-assets.i.posthog.com"
# The variable there was before the two above. Set, it is added to
# `connect-src` only (it used to widen `script-src` too); prefer
# CSP_CONNECT_ORIGINS.
ENV CSP_EXTRA_ORIGINS=""
# Origins the console may frame beyond 'self': sessions' previews, as a
# wildcard of the preview domain (`https://*.<PREVIEW_BASE_URL's domain>`).
# Empty, the Browser tab's frame is refused; see the /session-previews skill.
ENV CSP_FRAME_ORIGINS=""
ENV NGINX_ENVSUBST_FILTER='(API_UPSTREAM|NGINX_RESOLVER|CSP_CONNECT_ORIGINS|CSP_SCRIPT_ORIGINS|CSP_EXTRA_ORIGINS|CSP_FRAME_ORIGINS)'
COPY apps/web/nginx.conf /etc/nginx/templates/default.conf.template
EXPOSE 3000
CMD ["nginx", "-g", "daemon off;"]
