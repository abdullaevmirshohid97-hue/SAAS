#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad 2.0 — serverda BITTA buyruq: zaxira → deploy → bazalar → tekshiruv
# =============================================================================
# SERVERDA (root, SSH):
#   cd /opt/clary && git pull --ff-only origin main && bash scripts/sklad-v2-deploy.sh
# Kompyuterdan (xuddi shu narsa ssh orqali): powershell -File D:\1997\deploy-sklad-v2.ps1
#
# Tartib (har qadam tekshiriladi, xato bo'lsa darhol to'xtaydi):
#   0) git pull (main). Skriptning o'zi yangilansa — yangi nusxasi qayta ishga tushadi.
#   1) Oldindan tekshiruv: root, kerakli dasturlar, .env.local, disk joyi.
#   2) ZAXIRA — Sklad Postgres klasteri (BARCHA kompaniya bazalari):
#        /var/backups/clary-sklad/predeploy-YYYY-MM-DD-HHMMSS.sql.gz  (30 kun turadi)
#      API qayta ishga tushishidan OLDIN olinadi: yangi kod birinchi so'rovdayoq
#      kompaniya bazasini 2.0 sxemaga ko'taradi.
#   3) scripts/deploy-sklad.sh --no-admin — API (dist-sklad) + web-sklad build,
#      pm2 clary-sklad-api restart, /var/www/sklad (download/ saqlanadi).
#   4) BARCHA kompaniya bazalari joriy sxemaga (dist-sklad/sklad-migrate.js) —
#      har baza alohida tranzaksiyada: xato bo'lsa o'sha baza eski holida qoladi.
#   5) Tutun tekshiruvi: health, yangi API yo'llari (token'siz 401), SPA,
#      desktop-auth ko'prigi, https.
#
# Bayroq: --no-backup — zaxirasiz (faqat lokal "sklad" klasteri bo'lmasa kerak).
#
# Clinic'ga TEGMAYDI: clary-api qayta ishga tushirilmaydi (deploy-sklad.sh restart
# sonini tekshiradi), Clinic Supabase'ga migratsiya YO'Q.
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SELF="$REPO/scripts/sklad-v2-deploy.sh"
BACKUP_FILE=""

G='\033[0;32m'; B='\033[0;36m'; Y='\033[1;33m'; R='\033[0;31m'; N='\033[0m'
log()  { printf "\n${B}▶ %s${N}\n" "$*"; }
ok()   { printf "${G}✓${N} %s\n" "$*"; }
warn() { printf "${Y}⚠${N} %s\n" "$*"; }
die()  { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }
env_val() { grep -E "^(export[[:space:]]+)?$1=" "$REPO/.env.local" 2>/dev/null | tail -1 | cut -d= -f2- \
            | sed -E "s/^[\"']//; s/[\"'][[:space:]]*\$//" || true; }
looks_unset() { case "$1" in ""|*your-*|*YOUR_*|*placeholder*|*changeme*|*xxxx*) return 0 ;; esac; [ "${#1}" -lt 20 ]; }
# Kalit qiymati ishlab turgan pm2 jarayonidan (avval clary-sklad-api, keyin clary-api).
pm2_env_val() {
  pm2 jlist 2>/dev/null | KEY="$1" node -e "
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  let list=[];try{list=JSON.parse(s||'[]')}catch(e){}
  for(const n of ['clary-sklad-api','clary-api']){
    const p=list.find(x=>x.name===n);const e=(p&&p.pm2_env)||{};
    const v=e[process.env.KEY]||(e.env&&e.env[process.env.KEY]);
    if(v){console.log(v);return}
  }
  console.log('')
})" 2>/dev/null || true
}
http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@" || true; }

on_exit() {
  local rc=$?
  if [ "$rc" -ne 0 ] && [ -n "$BACKUP_FILE" ]; then
    printf "\nDeploy oldidan olingan zaxira joyida: %s\n" "$BACKUP_FILE" >&2
  fi
}
trap on_exit EXIT

# Butun ish funksiya ichida: bash uni OXIRIGACHA o'qib oladi, shuning uchun
# `git pull` shu faylning o'zini o'zgartirsa ham ishlab turgan nusxa buzilmaydi.
main() {
  local backup=true pulled=false arg
  for arg in "$@"; do
    case "$arg" in
      --no-backup) backup=false ;;
      --pulled) pulled=true ;;
      *) die "Noma'lum bayroq: $arg (bor: --no-backup)" ;;
    esac
  done
  cd "$REPO"

  # --- 0) Kod ------------------------------------------------------------------
  if ! $pulled; then
    log "Repo yangilanmoqda (main)"
    local before after prev
    prev="$(git rev-parse --short HEAD)"
    before="$(sha256sum "$SELF" | cut -d' ' -f1)"
    git fetch -q origin main || die "git fetch xato — internet/GitHub ulanishini tekshiring"
    git checkout -q main || die "git checkout main xato — git status ni yuboring"
    git pull --ff-only -q origin main || die "git pull xato — serverda lokal o'zgarish bormi? (git status ni yuboring)"
    after="$(sha256sum "$SELF" | cut -d' ' -f1)"
    export SKLAD_PREV_SHA="$prev"
    if [ "$before" != "$after" ]; then
      ok "Deploy skripti yangilandi — yangi nusxasi ishga tushirilmoqda"
      trap - EXIT
      exec bash "$SELF" --pulled "$@"
    fi
  fi
  local prev_sha="${SKLAD_PREV_SHA:-$(git rev-parse --short HEAD)}"
  ok "Kod: $(git log -1 --pretty='%h — %s')"

  # --- 1) Oldindan tekshiruv ---------------------------------------------------
  log "Oldindan tekshiruv"
  [ "$(id -u)" -eq 0 ] || die "root sifatida ishga tushiring (sudo -i)"
  local c
  for c in git node pnpm pm2 curl gzip sha256sum; do
    command -v "$c" >/dev/null 2>&1 || die "$c topilmadi"
  done
  [ -f "$REPO/.env.local" ] || die "$REPO/.env.local yo'q"
  [ -f apps/api/src/sklad-migrate.ts ] || die "Sklad 2.0 kodi yo'q (sklad-migrate.ts) — main'ga push qilinganmi?"
  local avail
  avail="$(df -Pm "$REPO" | awk 'NR==2 {print $4}')"
  [ "${avail:-0}" -ge 1024 ] || die "Diskda joy kam: ${avail:-?} MB bo'sh (build uchun kamida 1 GB kerak)"
  pm2 describe clary-sklad-api >/dev/null 2>&1 \
    || warn "pm2'da clary-sklad-api yo'q — birinchi marta ishga tushiriladi"
  ok "root, dasturlar, .env.local, disk (${avail} MB bo'sh)"

  # --- 2) Zaxira ---------------------------------------------------------------
  if $backup; then
    log "Zaxira: Sklad Postgres (barcha kompaniya bazalari)"
    command -v pg_lsclusters >/dev/null 2>&1 \
      || die "pg_lsclusters yo'q — lokal Postgres topilmadi. Zaxirasiz davom etish: --no-backup"
    local line ver port state wh_port dir dbs
    line="$(pg_lsclusters -h 2>/dev/null | awk '$2=="sklad" {print $1, $3, $4; exit}')"
    [ -n "$line" ] || die "'sklad' Postgres klasteri topilmadi (pg_lsclusters). Zaxirasiz davom etish: --no-backup"
    read -r ver port state <<<"$line"
    [ "$state" = "online" ] \
      || die "Sklad Postgres ($ver/sklad, port $port) holati: '$state' — avval: pg_ctlcluster $ver sklad start"
    # API aynan shu klasterdan foydalanayotganini tekshirish (boshqa bazani zaxiralab qo'ymaslik uchun)
    wh_port="$(env_val WAREHOUSE_DATABASE_ADMIN_URL | sed -nE 's#^[^@]*@[^:/]+:([0-9]+).*#\1#p')"
    if [ -n "$wh_port" ] && [ "$wh_port" != "$port" ]; then
      die "WAREHOUSE_DATABASE_ADMIN_URL porti ($wh_port) 'sklad' klasteri portiga ($port) mos emas — qaysi Postgres ishlatilayotganini tekshiring"
    fi
    dir=/var/backups/clary-sklad
    if [ ! -d "$dir" ]; then
      mkdir -p "$dir" && chown postgres:postgres "$dir" && chmod 700 "$dir"
    fi
    BACKUP_FILE="$dir/predeploy-$(date +%F-%H%M%S).sql.gz"
    if ! ( umask 077; cd /tmp && runuser -u postgres -- "/usr/lib/postgresql/$ver/bin/pg_dumpall" -p "$port" \
           | gzip -c > "$BACKUP_FILE" ); then
      rm -f "$BACKUP_FILE"; BACKUP_FILE=""
      die "Zaxira olinmadi (pg_dumpall) — deploy TO'XTATILDI, hech narsa o'zgarmadi"
    fi
    if ! gzip -t "$BACKUP_FILE"; then
      local broken="$BACKUP_FILE"; BACKUP_FILE=""
      die "Zaxira fayli buzuq ($broken) — deploy TO'XTATILDI, hech narsa o'zgarmadi"
    fi
    dbs="$(zcat "$BACKUP_FILE" | grep -c '^CREATE DATABASE' || true)"
    find "$dir" -maxdepth 1 -name 'predeploy-*.sql.gz' -mtime +30 -delete 2>/dev/null || true
    ok "$BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1), ${dbs:-0} ta baza)"
  else
    warn "Zaxira o'tkazib yuborildi (--no-backup)"
  fi

  # --- 2b) Suratlar papkasi + kunlik zaxira ---------------------------------------
  # Mahsulot/hujjat suratlari diskda (kontent-adreslangan, o'zgarmaydi) → kunlik
  # "hard-link" nusxa deyarli joy egallamaydi; 7 kun saqlanadi.
  local media_dir
  media_dir="$(env_val SKLAD_MEDIA_DIR)"; media_dir="${media_dir:-/var/lib/clary-sklad/media}"
  mkdir -p "$media_dir" && chmod 750 "$media_dir"
  cat > /etc/cron.d/clary-sklad-media-backup <<EOF
# CLARY Sklad — suratlar zaxirasi (hard-link nusxa, 7 kun)
45 3 * * * root d=/var/backups/clary-sklad/media-\$(date +\%F); [ -d "\$d" ] || cp -al "$media_dir" "\$d" 2>/dev/null || cp -a "$media_dir" "\$d"; find /var/backups/clary-sklad -maxdepth 1 -type d -name 'media-*' -mtime +7 -exec rm -rf {} +
EOF
  chmod 644 /etc/cron.d/clary-sklad-media-backup
  ok "Suratlar: $media_dir (kunlik zaxira 03:45 → /var/backups/clary-sklad/media-*)"

  # --- 3) Deploy ---------------------------------------------------------------
  log "Deploy: API + web-sklad (scripts/deploy-sklad.sh --no-admin)"
  bash scripts/deploy-sklad.sh --no-admin

  # --- 4) Kompaniya bazalari ---------------------------------------------------
  log "Kompaniya bazalari → joriy sxema"
  # Supabase kalitlari .env.local'da placeholder bo'lsa — ishlab turgan pm2 jarayonidan
  # (faylga YOZILMAYDI; 2026-07 server_env hodisasi).
  local key cur v
  for key in SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY SUPABASE_JWT_SECRET; do
    cur="$(env_val "$key")"
    if looks_unset "$cur"; then
      v="$(pm2_env_val "$key")"
      if [ -n "$v" ]; then export "$key=$v"; fi
    fi
  done
  [ -f apps/api/dist-sklad/sklad-migrate.js ] || die "apps/api/dist-sklad/sklad-migrate.js yo'q — build to'liq bo'lmagan"
  (cd apps/api && node dist-sklad/sklad-migrate.js) \
    || die "Kompaniya bazasini yangilashda xato — yuqoridagi ✗ qatorni yuboring (o'sha baza eski versiyada qoldi, ma'lumot buzilmagan)"
  ok "Barcha kompaniya bazalari joriy sxemada"

  # --- 5) Tutun tekshiruvi -----------------------------------------------------
  log "Tutun tekshiruvi"
  local port_api p code
  port_api="$(env_val SKLAD_API_PORT)"; port_api="${port_api:-4100}"
  [ "$(http_code "http://127.0.0.1:$port_api/api/v1/health")" = "200" ] || die "API health 200 emas (port $port_api)"
  ok "API health 200 (port $port_api)"
  for p in context dashboard stock documents pos/find users devices; do
    code="$(http_code "http://127.0.0.1:$port_api/api/v1/warehouse/$p")"
    [ "$code" = "401" ] || die "/warehouse/$p token'siz $code qaytardi (kutilgan 401) — eski API ishlayaptimi?"
  done
  ok "Yangi API yo'llari javob beradi (token'siz 401)"
  # 2.1: suratlar — imzosiz havola 403 (eski API'da bu yo'l yo'q → 404)
  code="$(http_code "http://127.0.0.1:$port_api/api/v1/warehouse-media/00000000-0000-4000-8000-000000000000/$(printf 'a%.0s' $(seq 1 64)).jpg")"
  [ "$code" = "403" ] || die "/warehouse-media imzosiz $code qaytardi (kutilgan 403) — Sklad 2.1 API ishga tushmagan"
  code="$(http_code -X POST "http://127.0.0.1:$port_api/api/v1/warehouse/products/00000000-0000-4000-8000-000000000000/images")"
  [ "$code" = "401" ] || die "/products/:id/images token'siz $code qaytardi (kutilgan 401)"
  ok "Suratlar API (2.1): imzoli havola va yuklash yo'llari bor"
  [ -f /var/www/sklad/index.html ] || die "/var/www/sklad/index.html yo'q"
  [ -f /var/www/sklad/desktop-auth.html ] || die "/var/www/sklad/desktop-auth.html yo'q (web-sklad eski build)"
  ok "web-sklad joylandi (/var/www/sklad)"
  if [ "$(http_code --resolve sklad.clary.uz:443:127.0.0.1 https://sklad.clary.uz/)" = "200" ]; then
    ok "https://sklad.clary.uz — 200"
  else
    warn "https://sklad.clary.uz ni server ichidan tekshirib bo'lmadi (Caddy) — brauzerda oching"
  fi
  local desktop_ok=false apk_ok=false
  if [ -f /var/www/sklad/download/CLARY-Sklad-setup.exe ]; then
    desktop_ok=true
    ok "Desktop o'rnatuvchi: https://sklad.clary.uz/download/CLARY-Sklad-setup.exe"
  else
    warn "Desktop o'rnatuvchi hali serverda yo'q (pastdagi 3-band)"
  fi
  if [ -f /var/www/sklad/download/CLARY-Sklad.apk ]; then
    apk_ok=true
    ok "Android ilova: https://sklad.clary.uz/download/CLARY-Sklad.apk"
  else
    warn "Android APK hali serverda yo'q (pastdagi 4-band)"
  fi

  printf "\n${G}📦 CLARY Sklad 2.0 ishlayapti: %s → %s${N}\n" "$prev_sha" "$(git rev-parse --short HEAD)"
  if [ -n "$BACKUP_FILE" ]; then echo "Deploy oldidan zaxira: $BACKUP_FILE"; fi
  cat <<'EOF'

Bir martalik (agar hali qilinmagan bo'lsa):
  1) Supabase Dashboard → Authentication → URL Configuration → Redirect URLs:
       https://sklad.clary.uz/**     (Google kirishi va desktop ko'prigi uchun)
  2) Brauzerda Ctrl+Shift+R → Sozlamalar → Kompaniya (rekvizitlar, kurs) →
     Bu qurilma (printer, chek o'lchami) → Xodimlar / Rollar.
EOF
  if ! $desktop_ok; then
    cat <<'EOF'
  3) Desktop o'rnatuvchini yuklash (Windows kompyuterdan, D:\SAAS ichida):
       powershell -ExecutionPolicy Bypass -File scripts\sklad-desktop-release.ps1 -SkipBuild -Upload
EOF
  fi
  if ! $apk_ok; then
    cat <<'EOF'
  4) Android APK ni yuklash (Windows kompyuterdan, D:\SAAS ichida):
       powershell -ExecutionPolicy Bypass -File scripts\sklad-mobile-build.ps1 -SkipPrebuild -Upload
EOF
  fi
}

main "$@"; exit $?
