FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS web
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/ ./
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_FIREBASE_STORAGE_BUCKET
ARG VITE_FIREBASE_MESSAGING_SENDER_ID
ENV VITE_AUTH_MODE=firebase
RUN npm run build
RUN node -e "require('node:fs').writeFileSync('web-realm.json', JSON.stringify({projectId:process.env.VITE_FIREBASE_PROJECT_ID,authDomain:process.env.VITE_FIREBASE_AUTH_DOMAIN}))"

FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS api
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /build/backend
COPY infrastructure/gcp/runtime/package.json infrastructure/gcp/runtime/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY backend/upstream/backend/tsconfig*.json backend/upstream/backend/nest-cli.json ./
COPY backend/upstream/backend/src/ ./src/
COPY backend/upstream/backend/prisma/schema.prisma ./prisma/schema.prisma
# Compile the selected product graph and its runtime-only SQL client. This does
# not run migrations or connect SQL; provisioning remains an explicit opt-in.
RUN ./node_modules/.bin/prisma generate && ./node_modules/.bin/tsc -p tsconfig.product.json \
 && ./node_modules/.bin/tsc -p tsconfig.outbox.json && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS product
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ARG VISIONARY_RELEASE_COMMIT
ARG VISIONARY_SOURCE_MANIFEST_SHA256
LABEL org.opencontainers.image.revision=$VISIONARY_RELEASE_COMMIT
LABEL org.visionary.source-manifest-sha256=$VISIONARY_SOURCE_MANIFEST_SHA256
ENV VISIONARY_RELEASE_COMMIT=$VISIONARY_RELEASE_COMMIT
ENV NODE_ENV=production PORT=8080 PUBLIC_ROOT=/app/public
WORKDIR /app/backend
COPY --from=api --chown=0:0 /build/backend/node_modules ./node_modules
COPY --from=api --chown=0:0 /build/backend/dist ./dist
COPY --from=web --chown=0:0 /build/frontend/dist /app/public
COPY --from=web --chown=0:0 /build/frontend/web-realm.json ./web-realm.json
USER node
EXPOSE 8080
CMD ["node", "dist/src/main-product.js"]
