#!/usr/bin/env bash
# =============================================================================
# Caddy: https://clary.uz/download/*.apk ni berish (Android ilova, UX reja 7-4)
# =============================================================================
# Fayl serverda (/var/www/download/Clary.apk), lekin Caddy faqat .exe/.sig/
# latest.json ni beradi — qolgani landing'ning 404 sahifasiga tushadi.
#
# Nima qiladi:
#   1) Caddy qaysi konfiguratsiya bilan ishlayotganini aniqlaydi (systemd ExecStart)
#      va @clary_dl qoidasi qaysi faylda ekanini topadi (import qilinganlar ham);
#   2) .apk qoidasi yo'q bo'lsa — @clary_dl dan OLDIN alohida handle bloki qo'shadi
#      (mavjud qatorlarga tegmaydi), zaxira oladi;
#   3) caddy validate — xato bo'lsa zaxiradan qaytaradi;
#   4) reload; Caddy admin API o'chirilgan bo'lsa reload ishlamaydi — unda
#      --restart bayrog'i bilan qayta ishga tushiring (boshqa saytlar ~2 soniya to'xtaydi);
#   5) https://clary.uz/download/Clary.apk ni tekshiradi.
#
# ISHLATISH (serverda):
#   cd /opt/clary && git pull --ff-only -q origin main && bash scripts/caddy-apk-rule.sh
#   bash scripts/caddy-apk-rule.sh --restart     # reload bo'lmasa
# =============================================================================
set -uo pipefail

RESTART=false
[ "${1:-}" = "--restart" ] && RESTART=true

G='\033[0;32m'; Y='\033[1;33m'; R='\033[0;31m'; B='\033[0;36m'; N='\033[0m'
ok()   { printf "${G}✓${N} %s\n" "$*"; }
warn() { printf "${Y}⚠${N} %s\n" "$*"; }
die()  { printf "${R}✗ %s${N}\n" "$*" >&2; exit 1; }
log()  { printf "\n${B}▶ %s${N}\n" "$*"; }

command -v caddy >/dev/null || die "caddy topilmadi"

log "Caddy konfiguratsiyasi"
CF="$(systemctl show caddy -p ExecStart 2>/dev/null | grep -oE -- '--config[= ]+[^ ;]+' | head -1 | sed -E 's/--config[= ]+//')"
[ -n "$CF" ] || CF=/etc/caddy/Caddyfile
[ -f "$CF" ] || die "Konfiguratsiya fayli topilmadi: $CF"
ok "Asosiy fayl: $CF"

# Asosiy fayl + import qilinganlar (oddiy yo'llar va glob).
FILES=("$CF")
while read -r imp; do
  case "$imp" in /*) ;; *) imp="$(dirname "$CF")/$imp" ;; esac
  for f in $imp; do [ -f "$f" ] && FILES+=("$f"); done
done < <(grep -E '^[[:space:]]*import[[:space:]]+' "$CF" | awk '{print $2}')

TARGET=""
for f in "${FILES[@]}"; do
  if grep -q '@clary_dl' "$f"; then TARGET="$f"; break; fi
done
[ -n "$TARGET" ] || die "@clary_dl qoidasi hech qaysi faylda topilmadi (${FILES[*]}) — clary.uz bloki qayerda?"
ok "@clary_dl: $TARGET"

if grep -qE 'download/\*\.apk|clary_apk' "$TARGET"; then
  ok "APK qoidasi faylda allaqachon bor — faqat qayta o'qitamiz"
else
  BK="$TARGET.bak-apk-$(date +%Y%m%d-%H%M%S)"
  cp "$TARGET" "$BK"
  # Birinchi @clary_dl qatoridan OLDIN alohida blok (mavjud qatorlar o'zgarmaydi).
  sed -i '0,/@clary_dl/s##@clary_apk path /download/*.apk\n  handle @clary_apk {\n    root * /var/www\n    header Content-Type "application/vnd.android.package-archive"\n    header Cache-Control "no-cache"\n    file_server\n  }\n\n  @clary_dl#' "$TARGET"
  ok "Blok qo'shildi (zaxira: $BK)"
  grep -n -A6 '@clary_apk path' "$TARGET" | head -8
fi

log "Tekshiruv (caddy validate)"
if ! caddy validate --config "$CF" --adapter caddyfile >/tmp/caddy-validate.log 2>&1; then
  tail -5 /tmp/caddy-validate.log
  if [ -n "${BK:-}" ]; then cp "$BK" "$TARGET"; warn "Xato — fayl zaxiradan qaytarildi"; fi
  die "Caddyfile tekshiruvdan o'tmadi"
fi
ok "Konfiguratsiya to'g'ri"

log "Caddy qayta o'qilmoqda"
if caddy reload --config "$CF" --adapter caddyfile >/tmp/caddy-reload.log 2>&1; then
  ok "caddy reload"
elif systemctl reload caddy >/dev/null 2>&1; then
  ok "systemctl reload caddy"
elif $RESTART; then
  systemctl restart caddy && ok "systemctl restart caddy" || die "Caddy qayta ishga tushmadi! systemctl status caddy"
else
  tail -3 /tmp/caddy-reload.log
  warn "Reload bo'lmadi (Caddy admin API o'chirilgan bo'lishi mumkin)."
  warn "Qayta ishga tushirish kerak — shu VPS dagi barcha saytlar ~2 soniya to'xtaydi:"
  warn "  bash scripts/caddy-apk-rule.sh --restart"
  exit 2
fi

sleep 1
log "https://clary.uz/download/Clary.apk"
ST="$(curl -s -o /dev/null -w '%{http_code} %{content_type} %{size_download}' -r 0-0 https://clary.uz/download/Clary.apk || true)"
case "$ST" in
  200*|206*) ok "Ishlayapti: $ST" ;;
  *) warn "Javob: $ST — fayl joyidami? ls -la /var/www/download/" ;;
esac
