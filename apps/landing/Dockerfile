FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

FROM base AS deps
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
# pnpm applies these on install; the lockfile records their hashes.
COPY patches ./patches
COPY apps/landing/package.json ./apps/landing/
COPY packages/mascots/package.json ./packages/mascots/
COPY packages/math/package.json ./packages/math/
COPY packages/shared/package.json ./packages/shared/
COPY packages/translations/package.json ./packages/translations/
COPY packages/tsconfig/package.json ./packages/tsconfig/
COPY packages/frontend/design-system/web/package.json ./packages/frontend/design-system/web/
RUN pnpm install --frozen-lockfile --filter @oppenheimer/landing...

FROM base AS builder
WORKDIR /app
COPY --from=deps /app ./
COPY . .
# Both go in the pages, so a build without them would link to localhost.
ARG VITE_LANDING_URL
ARG FRONTEND_URL
ENV VITE_LANDING_URL=$VITE_LANDING_URL \
    FRONTEND_URL=$FRONTEND_URL
RUN test -n "$VITE_LANDING_URL" && test -n "$FRONTEND_URL"
RUN pnpm --filter @oppenheimer/landing... build

FROM nginx:alpine AS runner
COPY apps/landing/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/landing/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
