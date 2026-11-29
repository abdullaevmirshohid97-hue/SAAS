#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad — ALOHIDA jarayonni (pm2: clary-sklad-api) prod'ga chiqarish (C1)
# =============================================================================
# Clinic'ga TEGMAYDI:
#   • clary-api (pm2) qayta ishga tushirilmaydi — skript oxirida restart soni
#     o'zgarmaganini tekshiradi;
#   • Clinic guard/obuna/jadvallari o'zgarmaydi; control-plane migratsiyasi
#     faqat YANGI warehouse_* jadval/funksiyalar qo'shadi;
#   • Caddy'ga avtomatik tegmaydi (5 sayt) — qo'lda qo'shish yo'riqnomasini beradi.
#
# Oldindan kerak (bir marta):
#   1) Alohida PostgreSQL server (Clinic Supabase EMAS) + CREATEDB/CREATEROLE
#      huquqli provisioner roli. /opt/clary/.env.local ga:
#        WAREHOUSE_DATABASE_ADMIN_URL=postgresql://clary_provisioner:...@HOST:5432/postgres
#        WAREHOUSE_DATABASE_SSLMODE=require   (lokal serverda: disable)
#        WAREHOUSE_BASE_DOMAIN=sklad.clary.uz
#        SKLAD_API_PORT=4100
#   2) DNS: sklad A 72.61.88.214 (+ har kompaniyaga <slug>.sklad A, yoki delegatsiya)
#
# ISHLATISH (serverda, /opt/clary):
#   bash scripts/deploy-sklad.sh            # migratsiya + build + pm2 + admin
#   bash scripts/deploy-sklad.sh --no-admin # web-admin'ni qayta yig'masdan
#   DATABASE_URL="postgresql://..." bash scripts/deploy-sklad.sh   # Clinic Supabase (control-plane)
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
MIGRATION="supabase/migrations/20261124000001_warehouse_control_plane.sql"
PM2_NAME="clary-sklad-api"
WITH_ADMIN=true
for arg in "$@"; do
  case "$arg" in
    --no-admin) WITH_ADMIN=false ;;
    *) echo "Nomaʼlum bayroq: $arg" >&2; exit 1 ;;
  esac
done

G='\033[0;32m'; B='\033[0;36m'; Y='\033[1;33m'; R='\033[0;31m'; N='\033[0m'
log()  { printf "\n${B}▶ %s${N}\n" "$*"; }
ok()   { printf "${G}✓${N} %s\n" "$*"; }
warn() { printf "${Y}⚠${N} %s\n" "$*"; }
die()  { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }
env_val() { grep -E "^(export[[:space:]]+)?$1=" "$REPO/.env.local" 2>/dev/null | tail -1 | cut -d= -f2- \
            | sed -E "s/^[\"']//; s/[\"'][[:space:]]*\$//" || true; }

cd "$REPO"

log "Repo yangilanmoqda"
# `a && b && c` da a/b yiqilsa set -e TO'XTATMAYDI (eski kod jimgina deploy bo'lardi) — shuning uchun || die.
git fetch -q origin main && git checkout -q main && git pull --ff-only -q origin main \
  || die "git fetch/pull xato — internet yoki serverdagi lokal o'zgarish (git status)"
HEAD_SHA="$(git rev-parse --short HEAD)"
ok "Repo: $HEAD_SHA — $(git log -1 --pretty=%s)"
[ -f apps/api/src/sklad-main.ts ] || die "Sklad kodi main'da yo'q (sklad-main.ts) — PR merge qilinganmi?"
[ -f "$MIGRATION" ] || die "Migratsiya fayli yo'q: $MIGRATION"

log "Sklad sozlamalari tekshirilmoqda"
WH_URL="$(env_val WAREHOUSE_DATABASE_ADMIN_URL)"
[ -n "$WH_URL" ] || die "WAREHOUSE_DATABASE_ADMIN_URL .env.local da yo'q"
case "$WH_URL" in
  *supabase.co*|*supabase.com*|*aoubdvlkcatbeifuysau*)
    die "WAREHOUSE_DATABASE_ADMIN_URL Clinic Supabase'ga qarayapti — TAQIQLANGAN (alohida server kerak)" ;;
esac
command -v psql >/dev/null || { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-client; }
export PGCONNECT_TIMEOUT=10
WH_SSL="$(env_val WAREHOUSE_DATABASE_SSLMODE)"
PRIV="$(PGSSLMODE="${WH_SSL:-require}" psql -w "$WH_URL" -tAX -c \
  "SELECT concat(rolcreatedb::int, rolcreaterole::int) FROM pg_roles WHERE rolname = current_user" 2>&1)" \
  || die "Sklad Postgres serveriga ulanib bo'lmadi: $(echo "$PRIV" | sed -E 's#postgres(ql)?://[^ ]+#[redacted]#g' | head -2)"
[ "$PRIV" = "11" ] || die "Provisioner rolida CREATEDB va CREATEROLE yo'q (natija: '$PRIV')"
ok "Sklad Postgres: ulanish bor, CREATEDB + CREATEROLE"

log "Control-plane migratsiyasi (Clinic Supabase'ga faqat YANGI warehouse_* obyektlar)"
STATE_FILE="$REPO/.migrations-applied"; touch "$STATE_FILE"
SIG="$(basename "$MIGRATION") $(sha256sum "$MIGRATION" | cut -d' ' -f1)"
# Qayta deploy: migratsiya allaqachon qo'llangan bo'lsa Clinic Supabase'ga ulanish
# SHART EMAS (Sklad 2.0 control-plane'ni o'zgartirmaydi).
if grep -qxF "$SIG" "$STATE_FILE" && [ -z "${DATABASE_URL:-}" ]; then
  ok "Migratsiya allaqachon qo'llangan ($(basename "$MIGRATION")) — Supabase tekshiruvi o'tkazib yuborildi"
else
if [ -z "${DATABASE_URL:-}" ]; then
  for f in "$REPO/.env.local" "$REPO/.env" "$REPO/apps/api/.env.local" "$HOME/.clary-db"; do
    [ -f "$f" ] || continue
    for key in DATABASE_URL_DIRECT DATABASE_URL SUPABASE_DB_URL; do
      val="$(grep -E "^(export[[:space:]]+)?${key}=" "$f" | tail -1 | cut -d= -f2- \
             | sed -E "s/^[\"']//; s/[\"'][[:space:]]*\$//" || true)"
      case "$val" in *aoubdvlkcatbeifuysau*) ;; *) continue ;; esac
      for cand in "${val/:6543\//:5432/}" "$val"; do
        if psql -w "$cand" -tAc 'select 1' >/dev/null 2>&1; then DATABASE_URL="$cand"; break 3; fi
      done
    done
  done
fi
[ -n "${DATABASE_URL:-}" ] || die "Clinic Supabase manzili topilmadi — DATABASE_URL=... bilan bering (D:/1997/PAROLLAR.md)"
if grep -qxF "$SIG" "$STATE_FILE"; then
  ok "Migratsiya allaqachon qo'llangan"
else
  psql -w "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -1 -f "$MIGRATION"
  echo "$SIG" >> "$STATE_FILE"
  ok "$(basename "$MIGRATION") qo'llandi"
fi
CHECK="$(psql -w "$DATABASE_URL" -tAX -c "
  SELECT (SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'warehouse\_%')
      || '/' || (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                 WHERE n.nspname='public' AND p.proname IN ('create_warehouse_tenant','claim_warehouse_provisioning',
                       'upsert_warehouse_db_secret','get_warehouse_db_secret'));")"
[ "$CHECK" = "5/4" ] || die "Control-plane tekshiruvi o'tmadi: '$CHECK' (kutilgan 5/4)"
ok "5 jadval, 4 funksiya bor"
fi

# Sklad API Supabase'ga (control-plane + login tekshiruvi) Clinic bilan BIR XIL
# kalitlar bilan ulanadi. 2026-07 hodisasi: .env.local'da kalitlar PLACEHOLDER
# bo'lib, clary-api pm2 keshidagi haqiqiy qiymatlar bilan ishlagan — yangi
# jarayon placeholder'ni o'qib "Invalid API key" berardi. Shunday bo'lsa,
# qiymat ishlab turgan clary-api jarayonidan olinadi (faylga YOZILMAYDI).
looks_unset() { case "$1" in ""|*your-*|*YOUR_*|*placeholder*|*changeme*|*xxxx*) return 0 ;; esac; [ "${#1}" -lt 20 ]; }
for key in SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY SUPABASE_JWT_SECRET; do
  cur="$(env_val "$key")"
  if looks_unset "$cur"; then
    from_pm2="$(pm2 jlist 2>/dev/null | KEY="$key" node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const p=JSON.parse(s||'[]').find(x=>x.name==='clary-api');const e=(p&&p.pm2_env)||{};console.log(e[process.env.KEY]||(e.env&&e.env[process.env.KEY])||'')})")"
    if [ -n "$from_pm2" ]; then
      export "$key=$from_pm2"
      warn "$key .env.local da yo'q/placeholder — ishlab turgan clary-api qiymati ishlatildi"
    else
      warn "$key .env.local da yo'q/placeholder va clary-api'da ham topilmadi"
    fi
  fi
done

CLINIC_RESTARTS_BEFORE="$(pm2 jlist 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const p=JSON.parse(s||'[]').find(x=>x.name==='clary-api');console.log(p?p.pm2_env.restart_time:'-')})")"

# Clinic API'ning dist/ papkasiga TEGILMAYDI: Sklad ALOHIDA papkaga (dist-sklad)
# yig'iladi. `nest build` dist/ ni o'chirib qayta yozardi — ishlab turgan clary-api
# keyingi restartgacha aralash fayllar bilan qolardi.
log "Bog'liqliklar (pnpm install — yangi apps/web-sklad paketi uchun ham)"
pnpm install --frozen-lockfile >/dev/null
ok "pnpm install"

log "Sklad build → apps/api/dist-sklad (Clinic dist/ ga tegilmaydi)"
pnpm -r --filter "./packages/**" run build >/dev/null
rm -rf apps/api/dist-sklad.new
(cd apps/api && NODE_OPTIONS="--max-old-space-size=${CLARY_BUILD_HEAP_MB:-3072}" \
  ./node_modules/.bin/tsc -p tsconfig.json --outDir dist-sklad.new)
[ -f apps/api/dist-sklad.new/sklad-main.js ] || die "dist-sklad.new/sklad-main.js yaratilmadi"
rm -rf apps/api/dist-sklad && mv apps/api/dist-sklad.new apps/api/dist-sklad
ok "apps/api/dist-sklad/sklad-main.js tayyor"

# Port: shu VPS'da boshqa ilovalar ham bor — SKLAD_API_PORT (4100) band bo'lsa
# (Sklad'ning o'zi emas), bo'sh port tanlanadi va .env.local ga yoziladi.
# (2026-11-30: 4100 ni boshqa jarayon egallagan edi — health 404 qaytardi.)
port_pids() { ss -ltnpH "sport = :$1" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u; }
pm2_pids() { pm2 jlist 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{for(const p of JSON.parse(s||'[]'))if(p.name==='$PM2_NAME'&&p.pid)console.log(p.pid)})"; }
is_ours() {
  # Port egasi Sklad pm2 jarayoni (yoki uning bolasi)mi
  local pid ours
  ours=" $(pm2_pids | tr '\n' ' ') "
  for pid in $(port_pids "$1"); do
    [[ "$ours" == *" $pid "* ]] && continue
    [[ "$ours" == *" $(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ') "* ]] && continue
    return 1
  done
  return 0
}
set_env() {
  if grep -qE "^(export[[:space:]]+)?$1=" "$REPO/.env.local"; then
    sed -i -E "s|^(export[[:space:]]+)?$1=.*|$1=$2|" "$REPO/.env.local"
  else
    printf '%s=%s\n' "$1" "$2" >> "$REPO/.env.local"
  fi
}
PORT="$(env_val SKLAD_API_PORT)"; PORT="${PORT:-4100}"
if [ -n "$(port_pids "$PORT")" ] && ! is_ours "$PORT"; then
  BUSY_PID="$(port_pids "$PORT" | head -1)"
  BUSY_WHO="$(ps -o args= -p "$BUSY_PID" 2>/dev/null | cut -c1-80)"
  NEW=""
  for p in $(seq 4101 4199); do
    [ -z "$(port_pids "$p")" ] && ! ss -ltnH "sport = :$p" 2>/dev/null | grep -q . && { NEW="$p"; break; }
  done
  [ -n "$NEW" ] || die "4101–4199 oralig'ida bo'sh port yo'q"
  warn "Port $PORT band: pid $BUSY_PID ($BUSY_WHO) — Sklad API $NEW portiga o'tkazildi"
  PORT="$NEW"
  set_env SKLAD_API_PORT "$PORT"
fi
export SKLAD_API_PORT="$PORT"

log "pm2: $PM2_NAME (port $PORT)"
if pm2 describe "$PM2_NAME" >/dev/null 2>&1; then
  pm2 restart "$PM2_NAME" --update-env >/dev/null
else
  (cd apps/api && pm2 start dist-sklad/sklad-main.js --name "$PM2_NAME" --time >/dev/null)
fi
pm2 save >/dev/null
ok "$PM2_NAME ishga tushdi (pm2 save)"

for i in $(seq 1 25); do
  curl -fsS --max-time 2 "http://127.0.0.1:$PORT/api/v1/health" 2>/dev/null | grep -q clary-sklad-api && break
  sleep 1
done
if ! curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/v1/health" 2>/dev/null | grep -q clary-sklad-api; then
  echo "--- port $PORT:"; ss -ltnp "sport = :$PORT" 2>/dev/null | tail -n +2 || true
  echo "--- javob:"; curl -s --max-time 3 "http://127.0.0.1:$PORT/api/v1/health" | head -c 300; echo
  echo "--- pm2 logs $PM2_NAME (oxirgi 40):"; pm2 logs "$PM2_NAME" --lines 40 --nostream 2>&1 | tail -45
  die "Sklad API javob bermadi (yuqoridagi loglarni yuboring)"
fi
ok "Sklad API: http://127.0.0.1:$PORT/api/v1/health"
DEEP="$(curl -fsS --max-time 10 "http://127.0.0.1:$PORT/api/v1/health?deep=1" || true)"
echo "$DEEP" | grep -q '"control_plane":"up"' \
  || die "Sklad API Supabase'ga ulana olmadi ($DEEP) — SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY: pm2 logs $PM2_NAME --lines 50"
echo "$DEEP" | grep -q '"warehouse_db":"up"' \
  || die "Sklad API kompaniya Postgres'iga ulana olmadi ($DEEP) — bash scripts/sklad-local-pg.sh"
ok "Chuqur tekshiruv: control-plane up, Sklad Postgres up"
ST="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/v1/tls-allowed?domain=begona-$$.sklad.clary.uz")"
[ "$ST" = "404" ] || die "tls-allowed begona domenga $ST qaytardi (kutilgan 404) — sertifikat limiti xavfi"
ok "TLS 'ask': ro'yxatda yo'q domen → 404"
ST="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/v1/admin/warehouses")"
[ "$ST" = "401" ] || warn "admin/warehouses token'siz $ST qaytardi (kutilgan 401)"

CLINIC_RESTARTS_AFTER="$(pm2 jlist 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const p=JSON.parse(s||'[]').find(x=>x.name==='clary-api');console.log(p?p.pm2_env.restart_time:'-')})")"
[ "$CLINIC_RESTARTS_BEFORE" = "$CLINIC_RESTARTS_AFTER" ] \
  || warn "clary-api restart soni o'zgardi ($CLINIC_RESTARTS_BEFORE → $CLINIC_RESTARTS_AFTER) — pm2 logs clary-api"
ok "Clinic API'ga tegilmadi (clary-api restart: $CLINIC_RESTARTS_AFTER)"

log "Ombor ilovasi (web-sklad) → /var/www/sklad"
# Supabase manzili/anon kaliti web-admin/web-clinic bilan bir xil (umumiy CLARY
# identifikatsiyasi) — o'sha ilovalarning build sozlamasidan olinadi.
if ! grep -q '^VITE_SUPABASE_URL=' apps/web-sklad/.env.local 2>/dev/null; then
  for f in apps/web-admin/.env.local apps/web-admin/.env.production apps/web-clinic/.env.production \
           apps/web-clinic/.env.local .env.local; do
    [ -f "$f" ] || continue
    if grep -qE '^VITE_SUPABASE_URL=https://' "$f" && grep -qE '^VITE_SUPABASE_ANON_KEY=.{20,}' "$f"; then
      grep -E '^VITE_SUPABASE_(URL|ANON_KEY)=' "$f" | sort -u > apps/web-sklad/.env.local
      ok "web-sklad Supabase sozlamasi: $f dan"
      break
    fi
  done
fi
grep -q '^VITE_SUPABASE_URL=' apps/web-sklad/.env.local 2>/dev/null \
  || die "apps/web-sklad/.env.local da VITE_SUPABASE_URL yo'q — web-admin/web-clinic .env fayllaridan topilmadi"
NODE_OPTIONS="--max-old-space-size=${CLARY_BUILD_HEAP_MB:-3072}" pnpm --filter @clary/web-sklad build >/dev/null
[ -f apps/web-sklad/dist/index.html ] || die "web-sklad build bo'lmadi"
WWW_SKLAD=/var/www/sklad
mkdir -p "$WWW_SKLAD" "$WWW_SKLAD/download"
# download/ — desktop o'rnatuvchisi (sklad-desktop-release.ps1 yuklaydi) saqlanadi.
find "${WWW_SKLAD:?}" -mindepth 1 -maxdepth 1 ! -name download -exec rm -rf {} +
cp -r apps/web-sklad/dist/* "$WWW_SKLAD"/
ok "/var/www/sklad yangilandi"

if $WITH_ADMIN; then
  log "web-admin (Super Admin → CLARY Sklad sahifasi)"
  bash "$REPO/scripts/deploy.sh" admin
fi

printf "\n${G}📦 CLARY Sklad API ishlayapti (%s)${N}\n" "$HEAD_SHA"
cat <<EOF

Keyingi qadam (bir marta): bash scripts/sklad-caddy.sh
  — sklad.clary.uz ni Caddy'ga xavfsiz qo'shadi (zaxira + validate + qaytarish), sertifikat avtomatik.
Hammasi bitta buyruqda: bash scripts/sklad-go-live.sh
EOF
