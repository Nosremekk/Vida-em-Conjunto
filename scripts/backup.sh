#!/usr/bin/env bash
set -euo pipefail

# Backup atômico para SQLite em modo WAL + arquivos de /data/uploads.
# Variáveis configuráveis via ambiente (ou .env):
#   DATA_DIR              Diretório de dados contendo app.db e uploads/ (padrão: ./data)
#   BACKUP_DIR            Diretório de destino dos backups (padrão: ./backups)
#   BACKUP_RETENTION_DAYS Quantidade de dias para reter arquivos antigos (padrão: 30)

DATA_DIR="${DATA_DIR:-./data}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"

DB_PATH="${DATA_DIR}/app.db"
UPLOADS_DIR="${DATA_DIR}/uploads"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"

if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "Erro: 'sqlite3' não encontrado no PATH." >&2
  exit 1
fi

if ! command -v tar >/dev/null 2>&1; then
  echo "Erro: 'tar' não encontrado no PATH." >&2
  exit 1
fi

if [ ! -f "${DB_PATH}" ]; then
  echo "Erro: banco SQLite não encontrado em '${DB_PATH}'." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"

DB_BACKUP_PATH="${BACKUP_DIR}/app-${TIMESTAMP}.db"
UPLOADS_BACKUP_PATH="${BACKUP_DIR}/uploads-${TIMESTAMP}.tar.gz"

echo "[backup] Iniciando backup atômico do SQLite WAL: ${DB_PATH}"
sqlite3 "${DB_PATH}" ".timeout 5000" ".backup '${DB_BACKUP_PATH}'"

echo "[backup] Validando integridade do banco copiado..."
INTEGRITY="$(sqlite3 "${DB_BACKUP_PATH}" "PRAGMA integrity_check;")"
if [ "${INTEGRITY}" != "ok" ]; then
  echo "Erro: falha na verificação de integridade do backup (${INTEGRITY})." >&2
  rm -f "${DB_BACKUP_PATH}"
  exit 1
fi

if [ -d "${UPLOADS_DIR}" ]; then
  echo "[backup] Compactando uploads de ${UPLOADS_DIR}..."
  tar -czf "${UPLOADS_BACKUP_PATH}" -C "${DATA_DIR}" uploads
else
  echo "[backup] Aviso: pasta '${UPLOADS_DIR}' não existe; pulando backup de uploads."
fi

if [[ "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ ]] && [ "${BACKUP_RETENTION_DAYS}" -gt 0 ]; then
  echo "[backup] Aplicando retenção (${BACKUP_RETENTION_DAYS} dias) em ${BACKUP_DIR}..."
  find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name "app-*.db" -o -name "uploads-*.tar.gz" \) \
    -mtime "+${BACKUP_RETENTION_DAYS}" -delete
fi

echo "[backup] Concluído com sucesso:"
echo "  - Banco:   ${DB_BACKUP_PATH} (integrity_check: ok)"
if [ -f "${UPLOADS_BACKUP_PATH}" ]; then
  echo "  - Uploads: ${UPLOADS_BACKUP_PATH}"
fi
