#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad — C2: izolyatsiya va baza yaratish sinovi HAQIQIY Sklad serverida
# =============================================================================
# Clinic API serverda (/opt/clary) ishga tushiriladi. .env.local dagi
# WAREHOUSE_DATABASE_ADMIN_URL ga qarshi integratsion testni yuritadi:
#   • 2 ta sinov kompaniyasi uchun alohida baza + rol yaratiladi;
#   • 1-kompaniya roli 2-kompaniya bazasiga ULANA OLMASLIGI (42501);
#   • PUBLIC'da CONNECT huquqi yo'qligi;
#   • kirim/chiqim/sotuv/qoldiq, qoldiqdan ko'p chiqim rad etilishi;
#   • tovar harakati tarixi o'zgarmasligi.
# Sinov bazalari va rollari oxirida O'CHIRILADI. Clinic bazasiga TEGMAYDI
# (control-plane soxtalashtirilgan — faqat Sklad Postgres serveri ishlatiladi).
#
# ISHLATISH:  bash scripts/sklad-isolation-check.sh
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
env_val() { grep -E "^(export[[:space:]]+)?$1=" "$REPO/.env.local" 2>/dev/null | tail -1 | cut -d= -f2- \
            | sed -E "s/^[\"']//; s/[\"'][[:space:]]*\$//" || true; }

URL="$(env_val WAREHOUSE_DATABASE_ADMIN_URL)"
[ -n "$URL" ] || { echo "✗ WAREHOUSE_DATABASE_ADMIN_URL .env.local da yo'q (avval sklad-pg-setup.sh)"; exit 1; }
case "$URL" in
  *supabase.co*|*supabase.com*|*aoubdvlkcatbeifuysau*)
    echo "✗ URL Clinic Supabase'ga qarayapti — TAQIQLANGAN"; exit 1 ;;
esac

export SKLAD_IT_PG_URL="$URL"
export WAREHOUSE_DATABASE_SSLMODE="$(env_val WAREHOUSE_DATABASE_SSLMODE)"
export WAREHOUSE_DATABASE_REJECT_UNAUTHORIZED="$(env_val WAREHOUSE_DATABASE_REJECT_UNAUTHORIZED)"
: "${WAREHOUSE_DATABASE_SSLMODE:=require}"

echo "▶ Izolyatsiya sinovi: $(echo "$URL" | sed -E 's#://[^@]+@#://***@#')"
cd apps/api
./node_modules/.bin/vitest run src/modules/warehouse/warehouse.provision.it.spec.ts --reporter verbose
echo
echo "✅ C2 o'tdi: kompaniya bazalari bir-biridan ajratilgan, ombor amallari to'g'ri."
