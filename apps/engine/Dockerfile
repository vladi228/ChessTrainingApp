# syntax=docker/dockerfile:1
# Engine service: native Stockfish for game reviews (called by the API inside the cluster).
# Build from the repo root:  docker build -f apps/engine/Dockerfile .

FROM node:22-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 PNPM_HOME=/pnpm
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/engine/package.json apps/engine/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @chess/engine...

COPY packages/shared packages/shared
COPY apps/engine apps/engine
RUN pnpm --filter @chess/engine build


# The official Stockfish 19 release, checked against the checksum GitHub publishes for it. The
# "universal" binary picks the fastest instruction set the CPU has (AVX2, AVX-VNNI, …) when it starts.
FROM debian:bookworm-slim AS stockfish
ADD --checksum=sha256:9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f \
    https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-linux-x86-64-universal.tar.gz /tmp/stockfish.tar.gz
RUN tar -xzf /tmp/stockfish.tar.gz -C /tmp \
 && install -m 0755 /tmp/stockfish/stockfish-linux-x86-64-universal /stockfish \
 && cp /tmp/stockfish/Copying.txt /stockfish-COPYING.txt \
 && printf 'uci\nquit\n' | /stockfish | grep -q '^uciok'


FROM node:22-bookworm-slim
ENV NODE_ENV=production STOCKFISH_PATH=/usr/local/bin/stockfish
WORKDIR /app
COPY --from=stockfish /stockfish /usr/local/bin/stockfish
COPY --from=stockfish /stockfish-COPYING.txt /usr/share/doc/stockfish/COPYING.txt
COPY --from=build /app/apps/engine/dist ./dist
# The image's built-in non-root user (uid 1000).
USER node
EXPOSE 3100
CMD ["node", "--enable-source-maps", "dist/server.js"]
