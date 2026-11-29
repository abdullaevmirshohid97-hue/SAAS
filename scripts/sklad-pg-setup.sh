#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad — kompaniya bazalari uchun ALOHIDA PostgreSQL server (C1)
# =============================================================================
# Bu skript YANGI (bo'sh) Ubuntu 22.04/24.04 serverda ishga tushiriladi —
# Clinic VPS'da EMAS (Clinic ma'lumoti bilan bir diskda bo'lmasin; lokalizatsiya
# uchun O'zbekistondagi data-markazdagi server afzal).
#
# Nima qiladi:
#   1) PostgreSQL 16 o'rnatadi (PGDG rasmiy repozitoriysi)
#   2) parol shifrlash: scram-sha-256; SSL yoqilgan (o'z-o'zidan imzolangan
#      sertifikat — ulanish shifrlanadi; tashqi CA kerak bo'lsa keyin almashtiriladi)
#   3) faqat Clinic API serveri IP'sidan (--allow-ip) hostssl ulanish
#   4) clary_provisioner roli: LOGIN CREATEDB CREATEROLE (superuser EMAS)
#   5) UFW: 5432 faqat --allow-ip uchun ochiladi
#   6) Clinic serverdagi /opt/clary/.env.local ga qo'yiladigan qatorlarni chiqaradi
#
# ISHLATISH (yangi serverda, root):
#   bash sklad-pg-setup.sh --allow-ip 72.61.88.214
#
# Bir xil serverda sinov (TAVSIYA ETILMAYDI, faqat staging): --local
# =============================================================================
set -euo pipefail

ALLOW_IP=""
LOCAL=false
while [ $# -gt 0 ]; do
  case "$1" in
    --allow-ip) ALLOW_IP="${2:-}"; shift 2 ;;
    --local) LOCAL=true; shift ;;
    *) echo "Nomaʼlum bayroq: $1" >&2; exit 1 ;;
  esac
done
G='\033[0;32m'; B='\033[0;36m'; R='\033[0;31m'; N='\033[0m'
log() { printf "\n${B}▶ %s${N}\n" "$*"; }
ok()  { printf "${G}✓${N} %s\n" "$*"; }
die() { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || die "root sifatida ishga tushiring"
if ! $LOCAL; then
  [[ "$ALLOW_IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die "--allow-ip <Clinic API server IPv4> kerak (yoki --local)"
fi

log "PostgreSQL 16 o'rnatilmoqda"
if ! command -v psql >/dev/null || ! psql --version | grep -q " 16"; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl ca-certificates gnupg lsb-release
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-16 ssl-cert
fi
ok "$(psql --version)"

CONF=/etc/postgresql/16/main
log "Sozlamalar (SSL, scram, tinglash manzili)"
cp -n "$CONF/postgresql.conf" "$CONF/postgresql.conf.bak-clary" || true
cp -n "$CONF/pg_hba.conf" "$CONF/pg_hba.conf.bak-clary" || true
set_conf() {
  local k="$1" v="$2"
  if grep -qE "^[#[:space:]]*${k}[[:space:]]*=" "$CONF/postgresql.conf"; then
    sed -i -E "s|^[#[:space:]]*${k}[[:space:]]*=.*|${k} = ${v}|" "$CONF/postgresql.conf"
  else
    echo "${k} = ${v}" >> "$CONF/postgresql.conf"
  fi
}
set_conf password_encryption "'scram-sha-256'"
set_conf ssl "on"
set_conf ssl_cert_file "'/etc/ssl/certs/ssl-cert-snakeoil.pem'"
set_conf ssl_key_file "'/etc/ssl/private/ssl-cert-snakeoil.key'"
if $LOCAL; then
  set_conf listen_addresses "'localhost'"
else
  set_conf listen_addresses "'*'"
fi
# Har kompaniya bazasi alohida ulanishlar hovuzini ochadi (5 tadan) — zaxira bilan.
set_conf max_connections "300"

# pg_hba: lokal peer (postgres), Clinic API IP'si faqat SSL + scram.
MARK="# --- CLARY Sklad ---"
if ! grep -qF "$MARK" "$CONF/pg_hba.conf"; then
  {
    echo "$MARK"
    if $LOCAL; then
      echo "host    all  all  127.0.0.1/32  scram-sha-256"
    else
      echo "hostssl all  all  ${ALLOW_IP}/32  scram-sha-256"
    fi
  } >> "$CONF/pg_hba.conf"
fi
systemctl restart postgresql
ok "PostgreSQL qayta ishga tushdi"

log "clary_provisioner roli"
PASS="$(openssl rand -base64 36 | tr -d '/+=' | head -c 40)"
sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clary_provisioner') THEN
    CREATE ROLE clary_provisioner LOGIN CREATEDB CREATEROLE;
  END IF;
END \$\$;
ALTER ROLE clary_provisioner WITH LOGIN CREATEDB CREATEROLE NOSUPERUSER PASSWORD '${PASS}';
-- template1'dan yangi bazalarga PUBLIC CONNECT tushmasin (har baza o'zi beradi).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL
ok "clary_provisioner tayyor (superuser emas)"

if ! $LOCAL && command -v ufw >/dev/null; then
  log "UFW: 5432 faqat ${ALLOW_IP} uchun"
  ufw allow from "$ALLOW_IP" to any port 5432 proto tcp >/dev/null
  ok "ufw qoidasi qo'shildi"
fi

HOST="$( $LOCAL && echo 127.0.0.1 || hostname -I | awk '{print $1}')"
SSLMODE="$( $LOCAL && echo disable || echo require)"
printf "\n${G}✅ Sklad PostgreSQL tayyor${N}\n"
cat <<EOF

Clinic API serverdagi /opt/clary/.env.local ga qo'shing (parolni xavfsiz joyda saqlang,
D:/1997/PAROLLAR.md):

WAREHOUSE_DATABASE_ADMIN_URL=postgresql://clary_provisioner:${PASS}@${HOST}:5432/postgres
WAREHOUSE_DATABASE_SSLMODE=${SSLMODE}
WAREHOUSE_DATABASE_REJECT_UNAUTHORIZED=false
WAREHOUSE_BASE_DOMAIN=sklad.clary.uz
SKLAD_API_PORT=4100

(REJECT_UNAUTHORIZED=false — sertifikat o'z-o'zidan imzolangan; ulanish baribir shifrlangan.
 Tashqi CA sertifikati qo'yilsa true qiling.)

Keyin Clinic serverda:  bash scripts/sklad-isolation-check.sh   (C2)
EOF
