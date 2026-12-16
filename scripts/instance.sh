#!/usr/bin/env bash
# Identidade desta cópia do Balcão.
#
# Deriva, de forma determinística, a partir do caminho absoluto do repositório:
#   - um id de instância (8 hex)
#   - um offset numérico (0..499) usado para portas
#   - porta da API, porta do front, nome do banco e pasta de anexos desta cópia.
#
# Como cada worktree vive num caminho diferente, duas cópias obtêm valores
# distintos sem precisar de configuração manual.

BALCAO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
BALCAO_STATE="$BALCAO_ROOT/.balcao"

_hash() {
  (cd "$BALCAO_ROOT" && node -e 'process.stdout.write(require("crypto").createHash("sha256").update(process.cwd()).digest("hex"))')
}

BALCAO_ID="$(_hash | cut -c1-8)"
BALCAO_OFFSET="$(node -e "process.stdout.write(String(parseInt('$(_hash | cut -c1-8)', 16) % 500))")"

BALCAO_API_PORT=$((4000 + BALCAO_OFFSET))
BALCAO_FRONT_PORT=$((5173 + BALCAO_OFFSET))
BALCAO_DB_NAME="balcao_${BALCAO_ID}"
BALCAO_UPLOAD_DIR="/tmp/balcao/uploads_${BALCAO_ID}"
