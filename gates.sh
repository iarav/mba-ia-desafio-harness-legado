#!/usr/bin/env bash
# Comando único de gates do Balcão.
# Roda todas as verificações (G1..G10 + regras próprias) sem parar na primeira
# falha e sai com código != 0 se qualquer regra falhar.
set -u

AQUI="$(cd "$(dirname "$0")" && pwd)"
exec node "$AQUI/scripts/gates.mjs" "$@"
