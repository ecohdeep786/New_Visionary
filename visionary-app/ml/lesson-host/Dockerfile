FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY contract.mjs worker.mjs serve.mjs dialogue.mjs tutor.mjs check.mjs check-tutor.mjs student.json teacher.json ./
COPY models/ ./models/
USER node
RUN node check.mjs
RUN node check-tutor.mjs
CMD ["node", "serve.mjs"]
