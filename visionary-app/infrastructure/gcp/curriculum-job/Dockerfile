FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /build/backend
COPY backend/upstream/backend/package.json backend/upstream/backend/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY backend/upstream/backend/src/ ./src/
COPY backend/upstream/backend/prisma/ ./prisma/
RUN ./node_modules/.bin/prisma generate \
    && ./node_modules/.bin/tsc --target ES2022 --module commonjs --skipLibCheck --rootDir . --outDir dist prisma/seed.ts

FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production CURRICULUM_IMPORT_APPLY=true CURRICULUM_IMPORT_TARGET=staging CURRICULUM_GRANTS_PATH=/app/curriculum-grants.sql
WORKDIR /app/backend
COPY --from=build --chown=node:node /build/backend/node_modules ./node_modules
COPY --from=build --chown=node:node /build/backend/dist ./dist
COPY --chown=node:node backend/upstream/backend/prisma/ ./prisma/
COPY --chown=node:node backend/upstream/backend/prisma/curriculum/ ./dist/prisma/curriculum/
COPY --chown=node:node infrastructure/gcp/project-api/curriculum-grants.sql /app/curriculum-grants.sql
COPY --chown=node:node infrastructure/gcp/curriculum-job/run.mjs /app/curriculum-job.mjs
COPY --chown=node:node infrastructure/gcp/curriculum-job/inspect.mjs ./curriculum-inspect.mjs
COPY --chown=node:node infrastructure/gcp/curriculum-job/baseline.mjs ./curriculum-baseline.mjs
COPY --chown=node:node infrastructure/gcp/curriculum-job/migration-ledger.mjs ./curriculum-migration-ledger.mjs
USER node
ENTRYPOINT ["node", "/app/curriculum-job.mjs"]
CMD ["status"]
