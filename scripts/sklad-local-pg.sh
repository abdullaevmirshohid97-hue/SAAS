#!/usr/bin/env bash
# =============================================================================
# CLARY Sklad — kompaniya bazalari uchun Postgres SHU VPS'da (alohida klaster)
# =============================================================================
# Clinic ma'lumotlari Supabase'da (bulutda) — bu skript ularga TEGMAYDI.
# VPS'dagi boshqa ilovalarga ham tegmaydi:
#   • ALOHIDA Postgres klaster "sklad" (o'z papkasi, o'z porti — 5433+), mavjud
#     Postgres (bo'lsa) va uning bazalari o'zgarmaydi;
#   • faqat 127.0.0.1 da tinglaydi — tashqaridan ulanib bo'lmaydi, firewall
#     (UFW) qoidalariga TEGILMAYDI;
#   • xotira cheklangan (shared_buffers 128MB, 60 ulanish) — Clinic API bilan
#     RAM talashmasin.
# Natija: provisioner roli (CREATEDB + CREATEROLE, superuser EMAS) va
# /opt/clary/.env.local ga Sklad sozlamalari (zaxira bilan). Qayta ishga
# tushirish xavfsiz (idempotent): parol saqlanadi, klaster qayta yaratilmaydi.
# Har kecha 03:30 da barcha kompaniya bazalari zaxirasi (7 kun saqlanadi).
#
# ISHLATISH (serverda, root):  bash scripts/sklad-local-pg.sh
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$REPO/.env.local"
CLUSTER="sklad"
ROLE="clary_provisioner"
BACKUP_DIR="/var/backups/clary-sklad"

G='\033[0;32m'; B='\033[0;36m'; Y='\033[1;33m'; R='\033[0;31m'; N='\033[0m'
log()  { printf "\n${B}▶ %s${N}\n" "$*"; }
ok()   { printf "${G}✓${N} %s\n" "$*"; }
warn() { printf "${Y}⚠${N} %s\n" "$*"; }
die()  { printf "\n${R}✗ %s${N}\n" "$*" >&2; exit 1; }
env_val() { grep -E "^(export[[:space:]]+)?$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- \
            | sed -E "s/^[\"']//; s/[\"'][[:space:]]*\$//" || true; }

[ "$(id -u)" = "0" ] || die "root sifatida ishga tushiring"
[ -f "$ENV_FILE" ] || die "$ENV_FILE topilmadi"
command -v apt-get >/dev/null || die "apt-get yo'q — skript Ubuntu/Debian uchun"

# --- 1) Postgres paketlari ----------------------------------------------------
log "PostgreSQL paketlari"
if ! command -v pg_lsclusters >/dev/null 2>&1 || [ -z "$(ls /usr/lib/postgresql 2>/dev/null)" ]; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-common >/dev/null
  # O'rnatishda standart "main" klaster (5432) avtomatik yaratilmasin — bizga
  # faqat alohida "sklad" klasteri kerak.
  if grep -qE '^[#[:space:]]*create_main_cluster' /etc/postgresql-common/createcluster.conf; then
    sed -i -E 's/^[#[:space:]]*create_main_cluster.*/create_main_cluster = false/' \
      /etc/postgresql-common/createcluster.conf
  else
    echo 'create_main_cluster = false' >> /etc/postgresql-common/createcluster.conf
  fi
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql postgresql-client >/dev/null
  ok "PostgreSQL o'rnatildi"
else
  ok "PostgreSQL bor — mavjud klasterlarga tegilmaydi"
fi
VER="$(ls /usr/lib/postgresql | sort -V | tail -1)"
[ -n "$VER" ] || die "PostgreSQL versiyasi aniqlanmadi"
ok "Versiya: $VER"
pg_lsclusters 2>/dev/null | sed 's/^/    /' || true

# --- 2) Alohida "sklad" klasteri ------------------------------------------------
log "Klaster: $VER/$CLUSTER"
PORT="$(pg_lsclusters -h 2>/dev/null | awk -v v="$VER" -v c="$CLUSTER" '$1==v && $2==c {print $3}')"
if [ -n "$PORT" ]; then
  ok "Klaster allaqachon bor (port $PORT)"
else
  PORT=""
  for p in 5433 5434 5435 5436 5437 5438 5439 5440; do
    if ! ss -ltnH 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$p\$" \
       && ! pg_lsclusters -h 2>/dev/null | awk '{print $3}' | grep -qx "$p"; then
      PORT="$p"; break
    fi
  done
  [ -n "$PORT" ] || die "5433–5440 oralig'ida bo'sh port topilmadi"
  pg_createcluster "$VER" "$CLUSTER" -p "$PORT" -- --auth-local=peer --auth-host=scram-sha-256 >/dev/null
  ok "Klaster yaratildi (port $PORT)"
fi
CONF_DIR="/etc/postgresql/$VER/$CLUSTER"
mkdir -p "$CONF_DIR/conf.d"
cat > "$CONF_DIR/conf.d/clary-sklad.conf" <<EOF
# CLARY Sklad — faqat lokal, kichik xotira (Clinic API bilan bitta VPS)
listen_addresses = '127.0.0.1'
port = $PORT
password_encryption = 'scram-sha-256'
max_connections = 60
shared_buffers = 128MB
effective_cache_size = 512MB
work_mem = 4MB
maintenance_work_mem = 64MB
EOF
grep -qE "^include_dir[[:space:]]*=[[:space:]]*'conf.d'" "$CONF_DIR/postgresql.conf" \
  || echo "include_dir = 'conf.d'" >> "$CONF_DIR/postgresql.conf"
# Faqat lokal ulanish: peer (postgres) + 127.0.0.1 scram.
cat > "$CONF_DIR/pg_hba.conf" <<'EOF'
# CLARY Sklad klasteri — faqat shu serverning o'zidan
local   all             postgres                                peer
local   all             all                                     peer
host    all             all             127.0.0.1/32            scram-sha-256
host    all             all             ::1/128                 scram-sha-256
EOF
systemctl enable "postgresql@$VER-$CLUSTER" >/dev/null 2>&1 || true
if pg_lsclusters -h | awk -v v="$VER" -v c="$CLUSTER" '$1==v && $2==c {print $4}' | grep -q online; then
  pg_ctlcluster "$VER" "$CLUSTER" restart
else
  pg_ctlcluster "$VER" "$CLUSTER" start
fi
for i in $(seq 1 20); do
  sudo -u postgres psql -p "$PORT" -tAc 'select 1' >/dev/null 2>&1 && break
  sleep 1
done
sudo -u postgres psql -p "$PORT" -tAc 'select 1' >/dev/null 2>&1 || die "Klaster ishga tushmadi: journalctl -u postgresql@$VER-$CLUSTER"
ok "Klaster ishlayapti: 127.0.0.1:$PORT"

# --- 3) Provisioner roli --------------------------------------------------------
log "Provisioner roli: $ROLE (CREATEDB + CREATEROLE, superuser emas)"
OLD_URL="$(env_val WAREHOUSE_DATABASE_ADMIN_URL)"
PW=""
case "$OLD_URL" in
  *"@127.0.0.1:$PORT/"*) PW="$(echo "$OLD_URL" | sed -E 's#^[a-z]+://[^:]+:([^@]+)@.*#\1#')" ;;
esac
[ -n "$PW" ] || PW="$(openssl rand -hex 24)"
sudo -u postgres psql -p "$PORT" -v ON_ERROR_STOP=1 -q -v pw="$PW" -v role="$ROLE" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN CREATEDB CREATEROLE PASSWORD %L', :'role', :'pw')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role') \gexec
SELECT format('ALTER ROLE %I LOGIN CREATEDB CREATEROLE NOSUPERUSER PASSWORD %L', :'role', :'pw') \gexec
-- Boshqa kompaniya rollari tizim bazalariga ham ulana olmasin.
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
SELECT format('GRANT CONNECT ON DATABASE postgres TO %I', :'role') \gexec
SQL
URL="postgresql://$ROLE:$PW@127.0.0.1:$PORT/postgres"
PRIV="$(PGSSLMODE=disable psql -w "$URL" -tAX -c "SELECT concat(rolcreatedb::int, rolcreaterole::int, rolsuper::int) FROM pg_roles WHERE rolname = current_user")"
[ "$PRIV" = "110" ] || die "Rol huquqlari kutilganidek emas: '$PRIV' (kutilgan 110)"
ok "$ROLE: ulanish bor, CREATEDB + CREATEROLE, superuser EMAS"

# --- 4) .env.local --------------------------------------------------------------
log ".env.local — Sklad sozlamalari"
cp -p "$ENV_FILE" "$ENV_FILE.bak-sklad-$(date +%Y%m%d-%H%M%S)"
set_env() {
  local key="$1" val="$2"
  if grep -qE "^(export[[:space:]]+)?$key=" "$ENV_FILE"; then
    # qiymatda faqat [a-z0-9:/@._-] — sed uchun xavfsiz ajratuvchi |
    sed -i -E "s|^(export[[:space:]]+)?$key=.*|$key=$val|" "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$val" >> "$ENV_FILE"
  fi
}
set_env WAREHOUSE_DATABASE_ADMIN_URL "$URL"
set_env WAREHOUSE_DATABASE_SSLMODE disable
set_env WAREHOUSE_BASE_DOMAIN sklad.clary.uz
# Port faqat birinchi marta (deploy-sklad.sh band bo'lsa boshqasini tanlaydi — ustidan yozilmasin)
grep -qE "^(export[[:space:]]+)?SKLAD_API_PORT=" "$ENV_FILE" || set_env SKLAD_API_PORT 4100
chmod 600 "$ENV_FILE"
ok "Yozildi (zaxira: $(ls -t "$ENV_FILE".bak-sklad-* | head -1))"

# --- 5) Kunlik zaxira -----------------------------------------------------------
log "Kunlik zaxira (03:30, 7 kun)"
mkdir -p "$BACKUP_DIR" && chown postgres:postgres "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"
cat > /etc/cron.d/clary-sklad-backup <<EOF
# CLARY Sklad — barcha kompaniya bazalari zaxirasi
30 3 * * * postgres pg_dumpall -p $PORT | gzip > $BACKUP_DIR/sklad-\$(date +\%F).sql.gz && find $BACKUP_DIR -name 'sklad-*.sql.gz' -mtime +7 -delete
EOF
chmod 644 /etc/cron.d/clary-sklad-backup
ok "/etc/cron.d/clary-sklad-backup → $BACKUP_DIR"

printf "\n${G}🗄  Sklad Postgres tayyor: 127.0.0.1:%s (klaster %s/%s)${N}\n" "$PORT" "$VER" "$CLUSTER"
echo "Keyingi qadam: bash scripts/deploy-sklad.sh"
