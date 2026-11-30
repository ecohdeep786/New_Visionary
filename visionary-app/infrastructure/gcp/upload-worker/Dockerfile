FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY infrastructure/gcp/data-job/package.json infrastructure/gcp/data-job/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY backend/upstream/backend/prisma/schema.prisma ./prisma/schema.prisma
RUN ./node_modules/.bin/prisma generate
COPY backend/upstream/backend/src/file ./src/file
COPY infrastructure/gcp/upload-worker/tsconfig.json ./
RUN ./node_modules/.bin/tsc -p tsconfig.json && npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /build/dist ./dist
COPY --from=build /build/node_modules ./node_modules
COPY infrastructure/gcp/upload-worker/worker.cjs infrastructure/gcp/upload-worker/environment.cjs ./
USER node
ENTRYPOINT ["node", "worker.cjs"]
