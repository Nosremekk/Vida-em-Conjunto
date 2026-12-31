#!/usr/bin/env bash
set -euo pipefail

# Script unificado de verificação, build Web, deploy na VPS e OTA (EAS Update).
# Sem segredos hardcoded: leia EXPO_TOKEN, EXPO_PUBLIC_API_URL e VPS_HOST do ambiente.
#
# Uso:
#   ./scripts/deploy-release.sh --message "feat: nova atualização"
#   ./scripts/deploy-release.sh --skip-api --skip-ota
#
# Variáveis opcionais:
#   VPS_HOST             Alias SSH da VPS (padrão: lectoria-vps)
#   VPS_APP_DIR          Diretório do projeto na VPS (padrão: /srv/nosreme/vida-em-conjunto)
#   EXPO_PUBLIC_API_URL  URL base da API (padrão: https://srv2137600.tailf5c3ce.ts.net/diario)
#   EXPO_PUBLIC_BASE_URL Prefixo Web (padrão: /diario)
#   EAS_BRANCH           Branch OTA do EAS Update (padrão: preview)
#   EXPO_TOKEN           Token EAS para disparar OTA automaticamente

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -f "${HOME}/.config/diario-release.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "${HOME}/.config/diario-release.env"
  set +a
fi

VPS_HOST="${VPS_HOST:-lectoria-vps}"
VPS_APP_DIR="${VPS_APP_DIR:-/srv/nosreme/vida-em-conjunto}"
EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-https://srv2137600.tailf5c3ce.ts.net/diario}"
EXPO_PUBLIC_BASE_URL="${EXPO_PUBLIC_BASE_URL:-/diario}"
EAS_BRANCH="${EAS_BRANCH:-preview}"
MESSAGE="release: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
SKIP_API=0
SKIP_OTA=0

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-api)
      SKIP_API=1
      shift
      ;;
    --skip-ota)
      SKIP_OTA=1
      shift
      ;;
    --message|-m)
      MESSAGE="${2:-$MESSAGE}"
      shift 2
      ;;
    --*)
      echo "Opção desconhecida: $1" >&2
      exit 1
      ;;
    *)
      MESSAGE="$1"
      shift
      ;;
  esac
done

export PATH="${HOME}/.local/bin:${PATH}"

echo "==> [1/5] Backend: pytest e ruff..."
cd "${ROOT_DIR}/backend"
if [ -x ".venv/bin/pytest" ]; then
  .venv/bin/pytest -v
  .venv/bin/ruff check .
else
  pytest -v
  ruff check .
fi

echo "==> [2/5] Frontend: checagem TypeScript (tsc)..."
cd "${ROOT_DIR}/mobile"
npx tsc --noEmit

echo "==> [3/5] Frontend: build Expo Web (${EXPO_PUBLIC_API_URL})..."
rm -rf dist
EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL}" \
EXPO_PUBLIC_BASE_URL="${EXPO_PUBLIC_BASE_URL}" \
npx expo export --platform web

echo "==> [4/5] VPS: sincronizando mobile/dist para ${VPS_HOST}:${VPS_APP_DIR}/mobile/dist/..."
rsync -avz --delete "${ROOT_DIR}/mobile/dist/" "${VPS_HOST}:${VPS_APP_DIR}/mobile/dist/"

if [ "${SKIP_API}" -eq 0 ]; then
  echo "==> [4b/5] VPS: atualizando repositório e reconstruindo API..."
  ssh -A "${VPS_HOST}" "cd ${VPS_APP_DIR} && git pull --ff-only && sudo ${VPS_APP_DIR}/deploy-local/update-api.sh"
else
  echo "==> [4b/5] --skip-api ativo: pulando rebuild da API na VPS."
fi

if [ "${SKIP_OTA}" -eq 0 ]; then
  if [ -n "${EXPO_TOKEN:-}" ]; then
    echo "==> [5/5] EAS Update OTA (branch: ${EAS_BRANCH})..."
    cd "${ROOT_DIR}/mobile"
    EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL}" \
      npx --yes eas-cli update --branch "${EAS_BRANCH}" --message "${MESSAGE}"
  else
    echo "==> [5/5] EXPO_TOKEN não definido; OTA não disparado automaticamente."
    echo "Para enviar OTA ao celular, execute:"
    echo "  cd ${ROOT_DIR}/mobile && EXPO_TOKEN=\"SEU_TOKEN\" EXPO_PUBLIC_API_URL=\"${EXPO_PUBLIC_API_URL}\" npx eas-cli update --branch ${EAS_BRANCH} --message \"${MESSAGE}\""
  fi
else
  echo "==> [5/5] --skip-ota ativo: pulando EAS Update."
fi

echo "==> Release concluído com sucesso."
