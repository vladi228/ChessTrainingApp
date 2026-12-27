# syntax=docker/dockerfile:1
# Production web app: the built frontend + Stockfish WASM files, served by nginx.
# Build from the repo root:  docker build -f apps/web/Dockerfile .

FROM node:22-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 PNPM_HOME=/pnpm
RUN corepack enable
WORKDIR /app

# Dependencies first, so this layer is cached until the lockfile changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @chess/web...

COPY packages/shared packages/shared
COPY apps/web apps/web
ARG APP_VERSION=dev
ENV VITE_APP_VERSION=$APP_VERSION
# Also copies Stockfish from node_modules into dist/engine (scripts/copy-engine.mjs).
RUN pnpm --filter @chess/web build


# Runs as uid 101 on port 8080; writes only to /tmp (works with a read-only root filesystem).
FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
