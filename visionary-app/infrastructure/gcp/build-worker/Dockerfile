FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5
WORKDIR /app
COPY infrastructure/gcp/build-worker/package.json infrastructure/gcp/build-worker/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY infrastructure/gcp/build-worker/worker.cjs infrastructure/gcp/build-worker/sandbox.cjs infrastructure/gcp/build-worker/sandbox-process.cjs infrastructure/gcp/build-worker/app-service.cjs ./
USER node
ENTRYPOINT ["node", "worker.cjs"]
