#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad — sklad.clary.uz ni SHU VPS'da to'liq ishga tushirish (bitta buyruq)
# =============================================================================
#   1) kod (main) yangilanadi;
#   2) Sklad Postgres — alohida lokal klaster (scripts/sklad-local-pg.sh);
#   3) izolyatsiya sinovi — 2 sinov kompaniyasi, bir-birining bazasiga kira
#      olmasligi (scripts/sklad-isolation-check.sh; sinov bazalari o'chiriladi);
#   4) control-plane migratsiyasi + Sklad API (pm2 clary-sklad-api) + ombor
#      ilovasi + Super Admin (scripts/deploy-sklad.sh);
#   5) Caddy: sklad.clary.uz + Let's Encrypt sertifikat (scripts/sklad-caddy.sh).
# Clinic'ga tegmaydi: clary-api qayta ishga tushirilmaydi, Clinic bazasiga faqat
# YANGI warehouse_* jadvallari qo'shiladi.
#
# ISHLATISH (serverda, root, /opt/clary):
#   bash scripts/sklad-go-live.sh
#   bash scripts/sklad-go-live.sh --skip-check   # izolyatsiya sinovisiz
# Qayta ishga tushirish xavfsiz — har qadam idempotent.
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SKIP_CHECK=false
for arg in "$@"; do
  case "$arg" in
    --skip-check) SKIP_CHECK=true ;;
    *) echo "Nomaʼlum bayroq: $arg" >&2; exit 1 ;;
  esac
done

G='\033[0;32m'; B='\033[1;35m'; R='\033[0;31m'; N='\033[0m'
step() { printf "\n${B}━━━ %s ━━━${N}\n" "$*"; }
die()  { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || die "root sifatida ishga tushiring"
cd "$REPO"

step "1/5 Kod (main)"
git fetch -q origin main && git checkout -q main && git pull --ff-only -q origin main
echo "Repo: $(git rev-parse --short HEAD) — $(git log -1 --pretty=%s)"
for f in scripts/sklad-local-pg.sh scripts/deploy-sklad.sh scripts/sklad-caddy.sh apps/api/src/sklad-main.ts; do
  [ -f "$f" ] || die "$f yo'q — Sklad kodi main'da emasmi?"
done

step "2/5 Sklad Postgres (lokal klaster)"
bash scripts/sklad-local-pg.sh

if $SKIP_CHECK; then
  step "3/5 Izolyatsiya sinovi — o'tkazib yuborildi (--skip-check)"
else
  step "3/5 Izolyatsiya sinovi"
  pnpm install --frozen-lockfile >/dev/null
  bash scripts/sklad-isolation-check.sh
fi

step "4/5 Sklad API + ombor ilovasi + Super Admin"
bash scripts/deploy-sklad.sh

step "5/5 Caddy + sertifikat"
bash scripts/sklad-caddy.sh

printf "\n${G}✅ CLARY Sklad ishga tushdi: https://sklad.clary.uz${N}\n"
cat <<'EOF'

Endi:
  1) admin.clary.uz → CLARY Sklad (Ctrl+Shift+R) → "Yangi Warehouse tenant":
       nomi, qisqa nom (masalan: test), egasining CLARY emaili → Yaratish.
     15–30 soniyada holati "Faol" bo'ladi (alohida baza yaratiladi).
  2) https://sklad.clary.uz → shu email bilan kirish → kompaniyani tanlash →
     Omborlar → Mahsulotlar → Kirim → Sotuv.
  3) "Google orqali kirish" uchun (bir marta): Supabase Dashboard →
     Authentication → URL Configuration → Redirect URLs ga qo'shing:
       https://sklad.clary.uz/**
     (email + parol bilan kirish buning'siz ham ishlaydi)

Holat:   pm2 status clary-sklad-api   |   pm2 logs clary-sklad-api --lines 50
Zaxira:  /var/backups/clary-sklad (har kecha 03:30, 7 kun)
EOF
