#!/usr/bin/env bash
# Derruba tudo o que a subida desta cópia iniciou: API, worker e front, além do
# banco desta cópia. Não afeta outras cópias nem o Postgres compartilhado.
set -euo pipefail

source "$(cd "$(dirname "$0")" && pwd)/scripts/instance.sh"

for name in front worker api; do
  pidfile="$BALCAO_STATE/$name.pid"
  if [ -f "$pidfile" ]; then
    pid=$(cat "$pidfile" 2>/dev/null || true)
    if [ -n "$pid" ]; then
      kill "$pid" 2>/dev/null || true
    fi
    rm -f "$pidfile"
  fi
done

sleep 1

# Garante que nenhum processo desta cópia sobreviveu (mata por PID, se ainda vivos).
for name in front worker api; do
  pidfile="$BALCAO_STATE/$name.pid"
  [ -f "$pidfile" ] && kill -9 "$(cat "$pidfile" 2>/dev/null)" 2>/dev/null || true
done

# Remove o banco desta cópia (o Postgres compartilhado continua no ar).
docker compose -f "$BALCAO_ROOT/docker-compose.yml" -p balcao exec -T db \
  dropdb -U balcao --if-exists --force "$BALCAO_DB_NAME" 2>/dev/null || true

echo "cópia ${BALCAO_ID} derrubada (API ${BALCAO_API_PORT}, front ${BALCAO_FRONT_PORT}, banco ${BALCAO_DB_NAME})"
