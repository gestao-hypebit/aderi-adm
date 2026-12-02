#!/usr/bin/env bash
# Backup completo do Supabase (banco + arquivos do Storage), criptografado.
#
# Variáveis obrigatórias:
#   DATABASE_URL               URI do Session pooler (porta 5432), com senha
#   SUPABASE_URL               https://<ref>.supabase.co
#   SUPABASE_SERVICE_ROLE_KEY  chave service_role (Settings > API)
#   BACKUP_PASSPHRASE          senha usada para criptografar o arquivo final
# Opcional:
#   BACKUP_DIR                 onde salvar (padrão: ./backups)
#
# Saída: $BACKUP_DIR/aderi-backup-AAAA-MM-DD_HHMM.tar.gz.gpg
set -euo pipefail

: "${DATABASE_URL:?defina DATABASE_URL}"
: "${SUPABASE_URL:?defina SUPABASE_URL}"
: "${SUPABASE_SERVICE_ROLE_KEY:?defina SUPABASE_SERVICE_ROLE_KEY}"
: "${BACKUP_PASSPHRASE:?defina BACKUP_PASSPHRASE}"

AQUI="$(cd "$(dirname "$0")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
CARIMBO="$(date -u +%Y-%m-%d_%H%M)"
NOME="aderi-backup-$CARIMBO"
TRAB="$(mktemp -d)"
trap 'rm -rf "$TRAB"' EXIT
OUT="$TRAB/$NOME"
mkdir -p "$OUT/storage" "$BACKUP_DIR"

echo "== versões"
pg_dump --version
psql "$DATABASE_URL" -Atc "select version()" | tee "$OUT/server_version.txt"

echo "== banco: schema public completo (formato custom, para pg_restore)"
pg_dump "$DATABASE_URL" --schema=public -Fc -f "$OUT/01_public.dump"

echo "== banco: schema public completo (SQL legível)"
pg_dump "$DATABASE_URL" --schema=public --no-owner --no-privileges -f "$OUT/02_public.sql"

echo "== banco: dados de auth (usuários/logins) e storage (metadados)"
pg_dump "$DATABASE_URL" --data-only --column-inserts \
  -t auth.users -t auth.identities -t storage.buckets -t storage.objects \
  -f "$OUT/03_auth_storage_data.sql"

echo "== banco: estrutura e policies do storage (referência)"
pg_dump "$DATABASE_URL" --schema-only -t storage.buckets -t storage.objects \
  -f "$OUT/04_storage_schema_policies.sql"

echo "== banco: contagem de linhas por tabela"
psql "$DATABASE_URL" -At -F $'\t' -c "
  select schemaname || '.' || relname, n_live_tup
  from pg_stat_user_tables
  where schemaname in ('public','auth','storage')
  order by 1" | tee "$OUT/contagens.tsv"

echo "== storage: arquivos"
node "$AQUI/storage-download.mjs" "$OUT/storage"

# Sanidade: o dump tem que listar tabelas; se vier vazio, falha o job.
TABELAS=$(pg_restore --list "$OUT/01_public.dump" | grep -c " TABLE DATA " || true)
echo "tabelas com dados no dump: $TABELAS"
if [ "$TABELAS" -lt 5 ]; then
  echo "ERRO: dump com poucas tabelas ($TABELAS) — algo está errado" >&2
  exit 1
fi

echo "== compactando e criptografando"
tar -C "$TRAB" -czf "$TRAB/$NOME.tar.gz" "$NOME"
gpg --batch --yes --pinentry-mode loopback --symmetric --cipher-algo AES256 \
  --passphrase "$BACKUP_PASSPHRASE" -o "$BACKUP_DIR/$NOME.tar.gz.gpg" "$TRAB/$NOME.tar.gz"

ls -lh "$BACKUP_DIR/$NOME.tar.gz.gpg"
echo "OK: $BACKUP_DIR/$NOME.tar.gz.gpg"
