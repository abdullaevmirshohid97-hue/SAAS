#!/usr/bin/env bash
# =============================================================================
# UX 2026-12 — Analitika yagona modul, yangi Kassa, ixcham Statsionar/Qabulxona,
# bemor ilovasi (Google), dublikat birlashtirish, Ilovalar QR, mavzular — prod'ga
# =============================================================================
# Reja: docs/plans/2026-12-analitika-kassa-ux-reja.md (fazalar 1–8)
#
# Nima qiladi:
#   1) repo'ni yangilaydi (git pull) va kod borligini tekshiradi
#   2) bazani topadi, oldingi migratsiyalarni tekshiradi
#   3) 3 ta migratsiya (har biri bitta tranzaksiyada, idempotent, faqat YANGI obyektlar):
#        20261202000001_finance_place_movements.sql  — Kassa: davr boshi/oxiri, oxirgi o'tkazma
#        20261202000002_portal_patient_links.sql     — bemor ilovasi: Gmail ↔ bemor kartasi
#        20261202000003_merge_patients.sql           — dublikat kartalarni birlashtirish
#   4) haqiqiy bazada sinaydi (faqat o'qiydi): Kassa qoldig'i = finance_balances_asof
#   5) api + web-clinic + web-admin + landing (scripts/deploy.sh all)
#   6) Caddy: /download/*.apk qoidasi yo'q bo'lsa qo'shadi (zaxira + validate + reload)
#   7) endpoint, bundle va versiyani tekshiradi
#
# Migratsiyasiz ham kod YIQILMAYDI: Kassa kartalari "degraded" (faqat qoldiq),
# bemor ilovasini ulash va birlashtirish tushunarli xato bilan to'xtaydi.
#
# ISHLATISH (serverda, /opt/clary ichida) — KECHQURUN, klinikalar yopilganda:
#
#   bash scripts/deploy-ux-2026-12.sh
#
#   Kompyuterdan bitta buyruq: scripts/deploy-ux-2026-12.ps1
#   Baza manzili serverdagi env fayllaridan (.env.local, .env, apps/api/.env*,
#   ~/.clary-db) avtomatik olinadi. Qo'lda:
#   DATABASE_URL="postgresql://..." bash scripts/deploy-ux-2026-12.sh
#
# Bayroqlar:
#   --db-only     faqat migratsiya + tekshiruv
#   --code-only   faqat kod (migratsiya avval qo'llangan bo'lsa)
#   --no-caddy    Caddy'ga tegmaslik
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
MIGRATIONS=(
  "supabase/migrations/20261202000001_finance_place_movements.sql"
  "supabase/migrations/20261202000002_portal_patient_links.sql"
  "supabase/migrations/20261202000003_merge_patients.sql"
)
MARKER_FILE="apps/web-clinic/src/components/period/period-picker.tsx"
WWW="/var/www/app"
LANDING="/var/www/landing"

DB_ONLY=false
CODE_ONLY=false
NO_CADDY=false
for arg in "$@"; do
  case "$arg" in
    --db-only)   DB_ONLY=true ;;
    --code-only) CODE_ONLY=true ;;
    --no-caddy)  NO_CADDY=true ;;
    *) echo "Nomaʼlum bayroq: $arg" >&2; exit 1 ;;
  esac
done

G='\033[0;32m'; B='\033[0;36m'; Y='\033[1;33m'; R='\033[0;31m'; N='\033[0m'
log()  { printf "\n${B}▶ %s${N}\n" "$*"; }
ok()   { printf "${G}✓${N} %s\n" "$*"; }
warn() { printf "${Y}⚠${N} %s\n" "$*"; }
die()  { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }

cd "$REPO"

log "Repo yangilanmoqda"
git fetch -q origin main
git checkout -q main
git pull --ff-only -q origin main
HEAD_SHA="$(git rev-parse --short HEAD)"
ok "Repo: $HEAD_SHA — $(git log -1 --pretty=%s)"
[ -f "$MARKER_FILE" ] || die "UX 2026-12 kodi repo'da yo'q ($MARKER_FILE) — git pull o'tmadimi?"
for m in "${MIGRATIONS[@]}"; do
  [ -f "$m" ] || die "Fayl topilmadi: $m (git pull o'tdimi?)"
done
ok "Kod va 3 ta migratsiya fayli bor"

STATE_FILE="$REPO/.migrations-applied"
touch "$STATE_FILE"
PENDING=()
for m in "${MIGRATIONS[@]}"; do
  sig="$(basename "$m") $(sha256sum "$m" | cut -d' ' -f1)"
  grep -qxF "$sig" "$STATE_FILE" || PENDING+=("$m")
done

if [ "$CODE_ONLY" = true ]; then
  warn "Baza o'tkazib yuborildi (--code-only)"
  if [ ${#PENDING[@]} -gt 0 ]; then
    warn "Migratsiyalar bu serverda qo'llangan deb belgilanmagan. Bazada bo'lmasa — Kassa"
    warn "kartalari faqat qoldiqni ko'rsatadi, bemor ilovasi va birlashtirish ishlamaydi."
  fi
else
  if ! command -v psql >/dev/null; then
    log "psql o'rnatilmoqda (postgresql-client)"
    apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-client \
      || die "psql o'rnatilmadi. Qo'lda: apt-get install -y postgresql-client"
  fi
  export PGCONNECT_TIMEOUT=10

  if [ -z "${DATABASE_URL:-}" ]; then
    log "Baza manzili serverdagi env fayllaridan qidirilmoqda"
    for f in "$REPO/.env.local" "$REPO/.env" "$REPO/apps/api/.env.local" "$REPO/apps/api/.env" \
             "$REPO/.env.production" "$HOME/.clary-db"; do
      [ -f "$f" ] || continue
      for key in DATABASE_URL_DIRECT DATABASE_URL SUPABASE_DB_URL; do
        val="$(grep -E "^(export[[:space:]]+)?${key}=" "$f" | tail -1 | cut -d= -f2- \
               | sed -E "s/^[\"']//; s/[\"'][[:space:]]*\$//" || true)"
        case "$val" in *aoubdvlkcatbeifuysau*) ;; *) continue ;; esac
        for cand in "${val/:6543\//:5432/}" "$val"; do
          if psql -w "$cand" -tAc 'select 1' >/dev/null 2>&1; then
            DATABASE_URL="$cand"
            ok "Baza: $f ($key)"
            break 3
          fi
        done
        warn "$f ($key) — ulanib bo'lmadi"
      done
    done
  fi
  [ -n "${DATABASE_URL:-}" ] || die "Baza manzili topilmadi. Qo'lda bering:

  DATABASE_URL=\"postgresql://postgres.aoubdvlkcatbeifuysau:PAROL@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres\" \\
    bash scripts/deploy-ux-2026-12.sh

Parol: D:/1997/PAROLLAR.md — DATABASE_URL_DIRECT qatorida 'postgres:' bilan '@' orasidagi qism.
Bir marta ~/.clary-db ga saqlansa, boshqa so'ralmaydi. Faqat kod: --code-only"
  psql -w "$DATABASE_URL" -tAc 'select 1' >/dev/null 2>&1 || die "Bazaga ulanib bo'lmadi (parol yoki manzil xato)"

  log "Oldingi migratsiyalar tekshirilmoqda"
  PREREQ="$(psql -w "$DATABASE_URL" -tAX -c "
    SELECT concat_ws(', ',
      CASE WHEN to_regprocedure('public.finance_balances_asof(uuid,date,text)') IS NULL
           THEN 'finance_balances_asof (20260810000001)' END,
      CASE WHEN NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                             WHERE n.nspname = 'public' AND p.proname = 'finance_method_class')
           THEN 'finance_method_class' END,
      CASE WHEN to_regclass('public.portal_users') IS NULL THEN 'portal_users (20260424001010)' END,
      CASE WHEN to_regclass('public.patient_ledger') IS NULL THEN 'patient_ledger' END);")"
  [ -z "$PREREQ" ] || die "Bazada oldingi obyektlar YO'Q: $PREREQ — hech narsa o'zgartirilmadi."
  ok "Oldingi migratsiyalar bor"

  if [ ${#PENDING[@]} -eq 0 ]; then ok "Migratsiyalar allaqachon qo'llangan"; fi
  for m in ${PENDING[@]+"${PENDING[@]}"}; do
    log "Migratsiya: $(basename "$m")"
    psql -w "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -1 -f "$m"
    echo "$(basename "$m") $(sha256sum "$m" | cut -d' ' -f1)" >> "$STATE_FILE"
    ok "$(basename "$m") qo'llandi"
  done

  log "PostgREST sxema keshi yangilanmoqda"
  psql -w "$DATABASE_URL" -q -c "NOTIFY pgrst, 'reload schema';"
  ok "NOTIFY pgrst yuborildi"

  log "Tekshirilmoqda"
  CHECK="$(psql -w "$DATABASE_URL" -tAX -c "
    SELECT (to_regprocedure('public.finance_place_movements(uuid,text,date,date)') IS NOT NULL)::int
         + (to_regprocedure('public.merge_patients(uuid,uuid,uuid,uuid)') IS NOT NULL)::int
         + (to_regclass('public.portal_patient_links') IS NOT NULL)::int
         + (to_regclass('public.patient_merges') IS NOT NULL)::int;")"
  [ "$CHECK" = "4" ] || die "Yangi obyektlar to'liq emas: $CHECK/4 — kod deploy QILINMADI"
  ok "finance_place_movements, merge_patients, portal_patient_links, patient_merges bor"

  # Haqiqiy klinikada: Kassa kartasi qoldig'i = oylik hisobot qoldig'i (faqat o'qiydi).
  SAMPLE="$(psql -w "$DATABASE_URL" -tAX -v ON_ERROR_STOP=1 -c "
    WITH c AS (
      SELECT t.clinic_id AS id FROM transactions t
       WHERE t.created_at > now() - interval '30 days'
       GROUP BY t.clinic_id ORDER BY count(*) DESC LIMIT 1
    ), d AS (SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date AS today)
    SELECT CASE WHEN
             ((m->'places'->0->>'closing')::bigint = b.cash_uzs)
         AND ((m->'places'->1->>'closing')::bigint = b.safe_uzs)
         AND ((m->'places'->2->>'closing')::bigint = b.pending_uzs)
         AND ((m->'places'->3->>'closing')::bigint = b.bank_uzs)
           THEN 'mos: kassa ' || b.cash_uzs || ', seyf ' || b.safe_uzs || ', yo''lda ' || b.pending_uzs || ', bank ' || b.bank_uzs
           ELSE 'FARQ: ' || (m->'places')::text || ' vs ' || row_to_json(b)::text END
      FROM c, d,
           LATERAL public.finance_place_movements(c.id, 'reception', d.today - 30, d.today) AS m,
           LATERAL public.finance_balances_asof(c.id, d.today, 'reception') AS b;" 2>&1)" \
    || die "finance_place_movements ishlamadi: $SAMPLE — kod deploy QILINMADI"
  case "$SAMPLE" in
    mos:*) ok "Sverka (eng faol klinika, 30 kun): $SAMPLE" ;;
    "")    warn "Oxirgi 30 kunda tranzaksiyali klinika topilmadi — sverka o'tkazib yuborildi" ;;
    *)     die "Sverka farqi: $SAMPLE — kod deploy QILINMADI" ;;
  esac
fi

$DB_ONLY && { ok "🗄  Baza tayyor (--db-only). Kod deploy qilinmadi."; exit 0; }

OLD_SHA="$(sed -nE 's/.*"sha":"([^"]+)".*/\1/p' "$WWW/version.json" 2>/dev/null || true)"

log "Kod deploy qilinmoqda (api + web-clinic + web-admin + landing)"
bash "$REPO/scripts/deploy.sh" all

# --- Caddy: Android APK (/download/*.apk) ---------------------------------------
if [ "$NO_CADDY" = false ] && [ -f /etc/caddy/Caddyfile ]; then
  log "Caddy: /download/*.apk qoidasi"
  if grep -qF '/download/*.apk' /etc/caddy/Caddyfile; then
    ok "Qoida allaqachon bor"
  elif grep -qE '^[[:space:]]*@clary_dl path /download/\*\.exe' /etc/caddy/Caddyfile; then
    BK="/etc/caddy/Caddyfile.bak-$(date +%Y%m%d-%H%M%S)"
    cp /etc/caddy/Caddyfile "$BK"
    sed -i -E 's#^([[:space:]]*@clary_dl path /download/\*\.exe.*)$#\1 /download/*.apk#' /etc/caddy/Caddyfile
    if caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
      if caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || systemctl reload caddy >/dev/null 2>&1; then
        ok "Qo'shildi va Caddy qayta o'qidi (zaxira: $BK)"
      else
        warn "Caddyfile yangilandi, lekin reload bo'lmadi. Kechqurun qo'lda: systemctl restart caddy"
        warn "(shu VPS dagi boshqa saytlar ham bir necha soniya to'xtaydi)"
      fi
    else
      cp "$BK" /etc/caddy/Caddyfile
      warn "Caddyfile tekshiruvdan o'tmadi — eski holatga qaytarildi. APK havolasi hali ishlamaydi."
    fi
  else
    warn "/etc/caddy/Caddyfile da @clary_dl qatori topilmadi — APK qoidasini qo'lda qo'shing"
    warn "(namuna: infra/caddy/Caddyfile)"
  fi
fi

log "Endpointlar tekshirilmoqda"
API="http://127.0.0.1:${API_PORT:-4000}"
check_route() {
  local method="$1" path="$2" want="$3" st
  st="$(curl -s -o /dev/null -w '%{http_code}' -X "$method" --max-time 5 "$API$path" || true)"
  if [[ "$st" =~ ^($want)$ ]]; then ok "$method $path → $st"
  elif [ "$st" = "404" ]; then die "$path YO'Q (404). API build eskimi? pm2 restart clary-api --update-env"
  else warn "$method $path kutilmagan status: $st (kutilgan: $want)"; fi
}
check_route GET   /api/v1/cashier/overview '401|403'
check_route GET   /api/v1/analytics/doctor-detail '400|401|403'
check_route GET   /api/v1/patients/duplicates '401|403'
check_route GET   /api/v1/patient/my-history '401|403'
check_route POST  /api/v1/patient/auth/google '401|403'
check_route PATCH /api/v1/auth/me/theme '400|401|403'

log "Bundle va versiya tekshirilmoqda"
NEW_SHA="$(sed -nE 's/.*"sha":"([^"]+)".*/\1/p' "$WWW/version.json" 2>/dev/null || true)"
[ "$NEW_SHA" = "$HEAD_SHA" ] || die "$WWW/version.json sha='$NEW_SHA', kutilgan '$HEAD_SHA' — build joylanmadi"
ok "$WWW/version.json → $NEW_SHA (avval: ${OLD_SHA:-?})"
grep -rqF "Naqdni seyfga o" "$WWW/assets" || die "Yangi Kassa bundle'da topilmadi"
grep -rqF "Rejim va mavzu" "$WWW/assets" || die "Ko'rinish (mavzular) bundle'da topilmadi"
grep -rqF "Dublikat kartalar" "$WWW/assets" || die "Bemorlar daftari yangilanishi bundle'da topilmadi"
ok "Analitika, Kassa, Bemorlar va Ko'rinish kodi bundle'da bor"
if [ -f "$LANDING/ilova/index.html" ] || [ -f "$LANDING/ilova.html" ]; then
  ok "clary.uz/ilova sahifasi joylandi"
else
  warn "clary.uz/ilova sahifasi landing build'da topilmadi — bash scripts/deploy.sh landing"
fi
if [ -f /var/www/download/Clary.apk ]; then
  ok "Android APK bor: https://clary.uz/download/Clary.apk"
else
  warn "Android APK hali yo'q — kompyuterdan: scripts/mobile-apk-publish.ps1 -Apk <fayl.apk>"
fi

PUBLIC_SHA="$(curl -fsS --max-time 10 "https://app.clary.uz/version.json?ts=$(date +%s)" \
  | sed -nE 's/.*"sha":"([^"]+)".*/\1/p' || true)"
if [ "$PUBLIC_SHA" = "$HEAD_SHA" ]; then
  ok "https://app.clary.uz/version.json → $PUBLIC_SHA"
else
  warn "https://app.clary.uz/version.json → '${PUBLIC_SHA:-javob yo‘q}' (kutilgan $HEAD_SHA) — kesh, 1–2 daqiqadan keyin qayta tekshiring"
fi

printf "\n${G}📊 UX 2026-12 joylandi (%s → %s)${N}\n" "${OLD_SHA:-?}" "$HEAD_SHA"
cat <<'EOF'

Tekshirish (brauzerda Ctrl+Shift+R):
  1) Menyu → "Analitika · pul · hisobotlar": tablar Umumiy / Pul / Shifokorlar / Xizmatlar /
     Hisobotlar / Quruvchi. Davr: "Moliyaviy oy" — sanalar va "solishtiruv" yozuvi ko'rinadi.
     Shifokor qatorini bosing → o'ng panel: kunma-kun bemorlar, xizmatlar, oxirgi cheklar.
  2) Pul tabi: "Sverka: Kassa ekrani bilan bir xil" (yashil). Qizil bo'lsa — xabar bering.
  3) Kassa: 4 karta (Kassada / Seyfda / O'tkazmada / Bankda) — davr boshi → oxiri va
     "Oxirgi seyfga o'tkazma: sana · summa · kim". "Naqdni seyfga o'tkazish" → "nima bo'ladi".
  4) Statsionar: xonalar xaritasi ixcham, o'ngda faol bemorlar jadvali "Balans" ustuni bilan.
  5) Qabulxona: katta sarlavha yo'q, smena yuqori qatorda, Ctrl+Enter — yakunlash.
  6) Bemorlar daftari → bemor: "Qarzni to'lash", "Pul qaytarish", "Bemor ilovasi (Gmail)".
     "Dublikat kartalar" (rahbar) — avval BITTA juftlikda sinab ko'ring.
  7) Sozlamalar → Ilovalar: 3 ta QR. Sozlamalar → Ko'rinish: rejim + 6 mavzu.
  8) Mobil: yangi APK (EAS) → scripts/mobile-apk-publish.ps1 → bemor "Google bilan kirish".
EOF
