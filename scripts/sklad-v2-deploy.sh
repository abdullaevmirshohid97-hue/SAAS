#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad 2.0 — serverda bitta buyruq bilan deploy (+ tekshiruv)
# =============================================================================
# Nima qiladi:
#   1) git pull (main)
#   2) scripts/deploy-sklad.sh --no-admin  → API (dist-sklad) + web-sklad build,
#      pm2 clary-sklad-api restart, /var/www/sklad yangilanadi (download/ saqlanadi)
#   3) BARCHA kompaniya bazalari 2.x sxemaga ko'tariladi (sklad-migrate.js) —
#      xato bo'lsa aniq kompaniya nomi bilan chiqadi, boshqalariga ta'sir qilmaydi
#   4) Tutun tekshiruvi: health, yangi API yo'llari (401 — token so'raydi), SPA,
#      desktop-auth ko'prigi
#
# Clinic'ga TEGMAYDI: clary-api qayta ishga tushirilmaydi, Clinic Supabase'ga
# migratsiya YO'Q (Sklad 2.0 faqat kompaniya bazalarini o'zgartiradi).
#
# ISHLATISH (serverda):
#   cd /opt/clary && git pull --ff-only origin main && bash scripts/sklad-v2-deploy.sh
# Kompyuterdan bitta buyruq: powershell -File D:\1997\deploy-sklad-v2.ps1
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
G='\033[0;32m'; B='\033[0;36m'; Y='\033[1;33m'; R='\033[0;31m'; N='\033[0m'
log()  { printf "\n${B}▶ %s${N}\n" "$*"; }
ok()   { printf "${G}✓${N} %s\n" "$*"; }
warn() { printf "${Y}⚠${N} %s\n" "$*"; }
die()  { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }
env_val() { grep -E "^(export[[:space:]]+)?$1=" "$REPO/.env.local" 2>/dev/null | tail -1 | cut -d= -f2- \
            | sed -E "s/^[\"']//; s/[\"'][[:space:]]*\$//" || true; }

log "Repo yangilanmoqda"
git fetch -q origin main && git checkout -q main && git pull --ff-only -q origin main
ok "$(git log -1 --pretty='%h — %s')"
[ -f apps/api/src/sklad-migrate.ts ] || die "Sklad 2.0 kodi main'da yo'q (sklad-migrate.ts) — push qilinganmi?"

log "Deploy (API + web-sklad)"
bash scripts/deploy-sklad.sh --no-admin

log "Kompaniya bazalari → Sklad 2.0 sxemasi"
# Supabase kalitlari .env.local'da placeholder bo'lsa — ishlab turgan clary-sklad-api dan.
looks_unset() { case "$1" in ""|*your-*|*YOUR_*|*placeholder*|*changeme*|*xxxx*) return 0 ;; esac; [ "${#1}" -lt 20 ]; }
for key in SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY SUPABASE_JWT_SECRET; do
  cur="$(env_val "$key")"
  if looks_unset "$cur"; then
    v="$(pm2 jlist 2>/dev/null | KEY="$key" node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const p=JSON.parse(s||'[]').find(x=>x.name==='clary-sklad-api')||JSON.parse(s||'[]').find(x=>x.name==='clary-api');const e=(p&&p.pm2_env)||{};console.log(e[process.env.KEY]||(e.env&&e.env[process.env.KEY])||'')})")"
    [ -n "$v" ] && export "$key=$v"
  fi
done
(cd apps/api && node dist-sklad/sklad-migrate.js) || die "Kamida bitta kompaniya bazasi yangilanmadi — yuqoridagi ✗ qatorni yuboring (baza eski versiyada qoldi, ma'lumot buzilmagan)"
ok "Barcha kompaniya bazalari yangilandi"

log "Tutun tekshiruvi"
PORT="$(env_val SKLAD_API_PORT)"; PORT="${PORT:-4100}"
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }
[ "$(code "http://127.0.0.1:$PORT/api/v1/health")" = "200" ] || die "health 200 emas"
ok "API health 200"
for p in context dashboard stock documents pos/find users devices; do
  c="$(code "http://127.0.0.1:$PORT/api/v1/warehouse/$p")"
  [ "$c" = "401" ] || die "/warehouse/$p token'siz $c qaytardi (kutilgan 401) — eski API ishlayaptimi?"
done
ok "Yangi API yo'llari javob beradi (token'siz 401)"
[ -f /var/www/sklad/index.html ] || die "/var/www/sklad/index.html yo'q"
[ -f /var/www/sklad/desktop-auth.html ] || die "desktop-auth.html yo'q (web-sklad eski build)"
ok "web-sklad joylandi"
if [ "$(code -H 'Host: sklad.clary.uz' https://sklad.clary.uz/ --resolve sklad.clary.uz:443:127.0.0.1 -k)" = "200" ]; then
  ok "https://sklad.clary.uz — 200"
else
  warn "https://sklad.clary.uz tekshirib bo'lmadi (Caddy) — brauzerda oching"
fi
if ls /var/www/sklad/download/CLARY-Sklad-setup.exe >/dev/null 2>&1; then
  ok "Desktop o'rnatuvchi: https://sklad.clary.uz/download/CLARY-Sklad-setup.exe"
else
  warn "Desktop o'rnatuvchi hali yuklanmagan — kompyuterdan: scripts/sklad-desktop-release.ps1 -Upload"
fi

printf "\n${G}📦 CLARY Sklad 2.0 ishlayapti.${N}\n"
cat <<'EOF'
Bir martalik (agar hali qilinmagan bo'lsa):
  • Supabase Dashboard → Authentication → URL Configuration → Redirect URLs:
      https://sklad.clary.uz/**   (Google kirishi va desktop ko'prigi uchun)
  • Brauzerda Ctrl+Shift+R → Sozlamalar → Kompaniya (rekvizitlar, kurs) →
    Bu qurilma (printer) → Xodimlar/Rollar.
EOF
