# syntax=docker/dockerfile:1
# Production API (Fastify). Also contains the migrate and admin CLI scripts:
#   node dist/migrate.js   apply database migrations (Kubernetes Job)
#   node dist/cli.js       invites, password resets (k exec)
# Build from the repo root:  docker build -f apps/api/Dockerfile .

FROM node:22-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 PNPM_HOME=/pnpm
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @chess/api...

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @chess/api build
# Production dependencies only, in a standalone folder (workspace packages are bundled into dist/).
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm --filter @chess/api deploy --prod --legacy /out


FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./
COPY --from=build /app/apps/api/dist ./dist
COPY --from=build /app/apps/api/drizzle ./drizzle
# The image's built-in non-root user (uid 1000).
USER node
EXPOSE 3000
CMD ["node", "--enable-source-maps", "dist/server.js"]
