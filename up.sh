#!/usr/bin/env bash
# Sobe o Balcão inteiro a partir de um clone limpo: Postgres, migrations, seed,
# API, worker e front — cada um nas portas desta cópia. É idempotente: rodar de
# novo sem derrubar não duplica nada.
set -euo pipefail

source "$(cd "$(dirname "$0")" && pwd)/scripts/instance.sh"
mkdir -p "$BALCAO_STATE"

# Instala o hook de pre-commit (roda os gates antes de cada commit).
# `--git-path hooks` resolve o diretório certo também em worktrees (onde `.git` é
# um arquivo, não uma pasta).
HOOKS_DIR="$(git -C "$BALCAO_ROOT" rev-parse --git-path hooks 2>/dev/null || true)"
if [ -n "$HOOKS_DIR" ]; then
  mkdir -p "$HOOKS_DIR"
  cp "$BALCAO_ROOT/scripts/pre-commit" "$HOOKS_DIR/pre-commit"
  chmod +x "$HOOKS_DIR/pre-commit"
fi

echo "→ instância ${BALCAO_ID} (API ${BALCAO_API_PORT}, front ${BALCAO_FRONT_PORT})"

# 1. Postgres compartilhado (um único container, projeto fixo "balcao").
docker compose -f "$BALCAO_ROOT/docker-compose.yml" -p balcao up -d

# espera o Postgres aceitar conexões (evita corrida logo após o start)
for _ in $(seq 1 30); do
  docker compose -p balcao exec -T db pg_isready -U balcao >/dev/null 2>&1 && break
  sleep 1
done

# 2. Cria o banco desta cópia, se ainda não existir.
if ! docker compose -p balcao exec -T db psql -U balcao -tAc "SELECT 1 FROM pg_database WHERE datname='${BALCAO_DB_NAME}'" | grep -q 1; then
  docker compose -p balcao exec -T db createdb -U balcao "$BALCAO_DB_NAME"
fi

# 3. Escreve os .env desta cópia.
cat > "$BALCAO_ROOT/api/.env" <<EOF
DATABASE_URL=postgresql://balcao:balcao@localhost:5432/${BALCAO_DB_NAME}
NODE_ENV=development
PORT=${BALCAO_API_PORT}
JWT_SECRET=dev-secret
AI_MODE=fake
OPENAI_API_KEY=
TRIAGE_INTERVAL_MS=2000
UPLOAD_DIR=${BALCAO_UPLOAD_DIR}
CORS_ORIGIN=http://localhost:${BALCAO_FRONT_PORT}
EOF

cat > "$BALCAO_ROOT/web/.env" <<EOF
VITE_API_URL=http://localhost:${BALCAO_API_PORT}
EOF

# 4. Dependências (respeitam o lockfile).
if [ ! -d "$BALCAO_ROOT/api/node_modules" ]; then (cd "$BALCAO_ROOT/api" && npm ci); fi
if [ ! -d "$BALCAO_ROOT/web/node_modules" ]; then (cd "$BALCAO_ROOT/web" && npm ci); fi

# 5. Migrations e seed (idempotentes).
(cd "$BALCAO_ROOT/api" && npx prisma generate >/dev/null 2>&1)
(cd "$BALCAO_ROOT/api" && npx prisma migrate deploy)
(cd "$BALCAO_ROOT/api" && npm run seed)

# 6. Sobe API, worker e front se a cópia ainda não estiver no ar.
if curl -sf "http://localhost:${BALCAO_API_PORT}/api/health" >/dev/null 2>&1; then
  echo "→ já está no ar; nada a iniciar."
else
  start_proc() {
    local name="$1" dir="$2"
    shift 2
    (
      cd "$dir"
      nohup "$@" > "$BALCAO_STATE/$name.log" 2>&1 &
      echo $! > "$BALCAO_STATE/$name.pid"
    )
  }

  start_proc api    "$BALCAO_ROOT/api" ./node_modules/.bin/tsx --env-file=.env src/main.ts
  start_proc worker "$BALCAO_ROOT/api" ./node_modules/.bin/tsx --env-file=.env src/jobs/triage-worker.ts
  start_proc front  "$BALCAO_ROOT/web" ./node_modules/.bin/vite --port "$BALCAO_FRONT_PORT"

  for _ in $(seq 1 30); do
    curl -sf "http://localhost:${BALCAO_API_PORT}/api/health" >/dev/null 2>&1 && break
    sleep 1
  done
fi

echo
echo "Balcão no ar:"
echo "  API:      http://localhost:${BALCAO_API_PORT}"
echo "  Front:    http://localhost:${BALCAO_FRONT_PORT}"
echo "  Banco:    ${BALCAO_DB_NAME} (Postgres local na porta 5432)"
echo "  Anexos:   ${BALCAO_UPLOAD_DIR}"
