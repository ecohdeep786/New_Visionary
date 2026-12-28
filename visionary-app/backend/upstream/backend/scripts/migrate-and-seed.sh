#!/bin/sh
# Init-container entrypoint: runs Prisma migrations and the idempotent curriculum importer.
#
# Behavior:
#   - Always runs `prisma migrate deploy` (idempotent).
#   - Always evaluates reviewed bundles, including newer revisions on populated databases.
#   - Dry-run by default; apply only with CURRICULUM_IMPORT_APPLY=true or the guarded force path.
set -e

echo "[migrate-and-seed] Running prisma migrate deploy..."
npx prisma migrate deploy

if [ "$SEED_ON_BOOT" = "force" ]; then
  if [ "$NODE_ENV" = "production" ]; then
    echo "[migrate-and-seed] Refusing force seed: NODE_ENV=production." >&2
    exit 1
  fi
  case "$DATABASE_URL" in
    *supabase.co*|*supabase.com*)
      echo "[migrate-and-seed] Refusing force seed: DATABASE_URL points at Supabase." >&2
      exit 1
      ;;
  esac
  if [ "$I_KNOW_WHAT_IM_DOING" != "1" ]; then
    echo "[migrate-and-seed] Refusing force seed: set I_KNOW_WHAT_IM_DOING=1 to confirm." >&2
    exit 1
  fi
  echo "[migrate-and-seed] force seed confirmed (I_KNOW_WHAT_IM_DOING=1)."
  export CURRICULUM_IMPORT_APPLY=true
fi

if [ "${CURRICULUM_IMPORT_APPLY:-}" != "true" ]; then
  echo "[migrate-and-seed] Dry run only: no master data will be written. Set CURRICULUM_IMPORT_APPLY=true and CURRICULUM_IMPORT_TARGET=development to apply reviewed bundles."
fi
echo "[migrate-and-seed] Running the reviewed curriculum importer..."
npx ts-node prisma/seed.ts

echo "[migrate-and-seed] Done."
