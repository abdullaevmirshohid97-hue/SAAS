#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad — sklad.clary.uz ni Caddy'ga XAVFSIZ qo'shish (sertifikat avtomatik)
# =============================================================================
# Serverdagi /etc/caddy/Caddyfile 5 ta saytga xizmat qiladi — skript faylni
# ALMASHTIRMAYDI, faqat oxiriga belgilangan blok qo'shadi (qayta ishlatilsa —
# o'sha blokni yangilaydi):
#   1) zaxira nusxa (/etc/caddy/Caddyfile.bak-sklad-<vaqt>);
#   2) yangi faylni `caddy validate` bilan tekshiradi — xato bo'lsa HECH NARSA
#      o'zgarmaydi;
#   3) systemctl restart caddy (admin API o'chiq — reload ishlamaydi; boshqa
#      saytlar 1–2 soniya uziladi);
#   4) Caddy ko'tarilmasa yoki boshqa saytlar javob bermasa — ESKI faylni qaytaradi.
# Sertifikat: Let's Encrypt (HTTP-01), DNS sklad A 72.61.88.214 bo'lishi shart.
#
# ISHLATISH (serverda, root):  bash scripts/sklad-caddy.sh
# =============================================================================
set -euo pipefail

CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
DOMAIN="${SKLAD_DOMAIN:-sklad.clary.uz}"
ENV_FILE="$(cd "$(dirname "$0")/.." && pwd)/.env.local"
# Port — deploy-sklad.sh tanlagan (4100 band bo'lsa boshqasi), .env.local dan.
PORT="${SKLAD_API_PORT:-$(grep -E '^(export[[:space:]]+)?SKLAD_API_PORT=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "\"' ")}"
PORT="${PORT:-4100}"
WWW="/var/www/sklad"
BEGIN="# >>> CLARY Sklad (scripts/sklad-caddy.sh) >>>"
END="# <<< CLARY Sklad <<<"

G='\033[0;32m'; B='\033[0;36m'; Y='\033[1;33m'; R='\033[0;31m'; N='\033[0m'
log()  { printf "\n${B}▶ %s${N}\n" "$*"; }
ok()   { printf "${G}✓${N} %s\n" "$*"; }
warn() { printf "${Y}⚠${N} %s\n" "$*"; }
die()  { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || die "root sifatida ishga tushiring"
command -v caddy >/dev/null || die "caddy topilmadi"
[ -f "$CADDYFILE" ] || die "$CADDYFILE topilmadi"
[ -f "$WWW/index.html" ] || die "$WWW/index.html yo'q — avval bash scripts/deploy-sklad.sh"
curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/v1/health" >/dev/null \
  || die "Sklad API (127.0.0.1:$PORT) javob bermayapti — avval bash scripts/deploy-sklad.sh"

log "DNS: $DOMAIN"
IP="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}')"
MYIP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
[ -n "$IP" ] || die "$DOMAIN DNS'da topilmadi — ahost.uz: sklad A $MYIP"
[ "$IP" = "$MYIP" ] || warn "$DOMAIN → $IP, server IP → $MYIP (mos emas — sertifikat olinmasligi mumkin)"
ok "$DOMAIN → $IP"

log "Caddyfile (zaxira + validate)"
BAK="$CADDYFILE.bak-sklad-$(date +%Y%m%d-%H%M%S)"
cp -p "$CADDYFILE" "$BAK"
ok "Zaxira: $BAK"

# Vaqtinchalik fayl Caddyfile bilan BIR papkada — nisbiy import yo'llari to'g'ri tekshirilsin.
TMP="$(mktemp "$(dirname "$CADDYFILE")/.Caddyfile.sklad.XXXXXX")"
# Avvalgi Sklad blokini (bo'lsa) olib tashlaymiz — qayta ishga tushirish xavfsiz.
awk -v b="$BEGIN" -v e="$END" '
  $0 == b {skip=1; next}
  $0 == e {skip=0; next}
  !skip {print}
' "$CADDYFILE" > "$TMP"
# Qo'lda yozilgan sklad.clary.uz bloki bo'lsa — ikki marta e'lon qilinmasin.
if grep -qE "^[[:space:]]*(https?://)?${DOMAIN//./\\.}([[:space:]]|,|\{|$)" "$TMP"; then
  rm -f "$TMP"
  die "$CADDYFILE da $DOMAIN bloki (qo'lda) allaqachon bor — uni o'chiring yoki tekshiring"
fi
cat >> "$TMP" <<EOF

$BEGIN
# Ombor ilovasi (apps/web-sklad) + /api → Sklad API ($PORT, pm2 clary-sklad-api).
# Kompaniya ilovada tanlanadi (X-Sklad-Tenant) — har kompaniyaga DNS shart emas.
$DOMAIN {
	encode zstd gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:$PORT
	}
	handle {
		root * $WWW
		try_files {path} /index.html
		file_server
	}
	@html path / /index.html
	header @html Cache-Control "no-cache"
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options "nosniff"
		Referrer-Policy "strict-origin-when-cross-origin"
		X-Robots-Tag "noindex, nofollow"
		-Server
	}
}
$END
EOF
if ! VOUT="$(caddy validate --config "$TMP" --adapter caddyfile 2>&1)"; then
  echo "$VOUT" | tail -15
  rm -f "$TMP"
  die "caddy validate o'tmadi — $CADDYFILE O'ZGARTIRILMADI"
fi
ok "caddy validate: OK"

# Boshqa saytlar hozir ishlayaptimi (keyin solishtirish uchun)
SITES="$(grep -oE '^[a-z0-9.-]+\.[a-z]{2,}' "$TMP" | grep -v "^$DOMAIN\$" | sort -u | head -8)"
declare -A BEFORE=()
for s in $SITES; do
  BEFORE[$s]="$(curl -s -o /dev/null -w '%{http_code}' --max-time 6 "https://$s/" || true)"
done

log "Qo'llash: systemctl restart caddy"
install -m 644 "$TMP" "$CADDYFILE"
rm -f "$TMP"
restore() {
  warn "ESKI Caddyfile qaytarilmoqda ($BAK)"
  cp -p "$BAK" "$CADDYFILE"
  systemctl restart caddy || true
}
if ! systemctl restart caddy; then
  restore
  die "Caddy qayta ishga tushmadi — eski holat qaytarildi (journalctl -u caddy -n 50)"
fi
sleep 3
if ! systemctl is-active --quiet caddy; then
  restore
  die "Caddy ishlamayapti — eski holat qaytarildi (journalctl -u caddy -n 50)"
fi
ok "Caddy ishlayapti"

# Boshqa saytlar avvalgidek javob beryaptimi
BROKEN=""
for s in $SITES; do
  now="$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "https://$s/" || true)"
  if [ "${BEFORE[$s]}" != "000" ] && [ "$now" = "000" ]; then BROKEN="$BROKEN $s"; fi
  printf "    %-28s %s → %s\n" "$s" "${BEFORE[$s]}" "$now"
done
if [ -n "$BROKEN" ]; then
  restore
  die "Boshqa saytlar javob bermay qoldi:$BROKEN — eski holat qaytarildi"
fi
ok "Boshqa saytlar ishlayapti"

log "Sertifikat va sayt: https://$DOMAIN (birinchi marta 10–60 s)"
CODE="000"
for i in $(seq 1 30); do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "https://$DOMAIN/api/v1/health" || true)"
  [ "$CODE" = "200" ] && break
  sleep 3
done
if [ "$CODE" = "200" ]; then
  ok "https://$DOMAIN/api/v1/health → 200 (sertifikat bor)"
  WEB="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "https://$DOMAIN/")"
  [ "$WEB" = "200" ] && ok "https://$DOMAIN/ → 200 (ombor ilovasi)" || warn "https://$DOMAIN/ → $WEB"
else
  warn "https://$DOMAIN hali javob bermadi ($CODE). Sertifikat jarayoni: journalctl -u caddy -n 80 | grep -i $DOMAIN"
  warn "DNS yangi qo'shilgan bo'lsa bir necha daqiqa kuting va: curl -I https://$DOMAIN"
fi
printf "\n${G}🌐 %s Caddy'ga qo'shildi${N} (zaxira: %s)\n" "$DOMAIN" "$BAK"
