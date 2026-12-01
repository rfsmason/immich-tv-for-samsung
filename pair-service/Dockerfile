# The Immich TV pairing service (README.md). Build from this folder:
#   docker build -t immich-tv-pair pair-service
FROM node:22-alpine

WORKDIR /app
COPY src ./src
COPY public ./public

ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000

HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- "http://127.0.0.1:3000${BASE_PATH:-/tv-pair}/api/info" || exit 1

# Node 22.18 and later run TypeScript directly (type stripping).
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.ts"]
