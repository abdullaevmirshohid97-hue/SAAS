#!/usr/bin/env bash
# =============================================================================
# Clary — pgTAP RLS izolyatsiya testlari
# Ishlatish: pnpm test:rls   (CI: Supabase lokal steki, port 54322)
# Talab: pgtap kengaytmasi + pg_prove; ulanish PGHOST/PGPORT/PGPASSWORD yoki
# DATABASE_URL orqali.
# =============================================================================
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

echo "[rls] pgTAP RLS testlari: $DIR/specs"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "CREATE EXTENSION IF NOT EXISTS pgtap;"

# pg_prove DATABASE_URL'ni o'zi tushunmaydi — PG* o'zgaruvchilari orqali.
export PGHOST="${PGHOST:-$(echo "$DATABASE_URL" | sed -nE 's|.*@([^:/]+).*|\1|p')}"
export PGPORT="${PGPORT:-$(echo "$DATABASE_URL" | sed -nE 's|.*:([0-9]+)/.*|\1|p')}"
export PGUSER="${PGUSER:-$(echo "$DATABASE_URL" | sed -nE 's|.*://([^:]+):.*|\1|p')}"
export PGPASSWORD="${PGPASSWORD:-$(echo "$DATABASE_URL" | sed -nE 's|.*://[^:]+:([^@]+)@.*|\1|p')}"
export PGDATABASE="${PGDATABASE:-$(echo "$DATABASE_URL" | sed -nE 's|.*/([^/?]+)(\?.*)?$|\1|p')}"

pg_prove --ext .sql --recurse "$DIR/specs/"
