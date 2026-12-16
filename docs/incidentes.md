# Registro de incidentes

Erros reais cometidos durante o trabalho e a mudança no harness (gate, hook, script ou documento) que impede que se repitam.

## 1. A seed não aguentava uma segunda subida

**O que aconteceu:** rodar a seed de novo quebrava com `P2002` (`Unique constraint failed` no e-mail), porque ela criava os usuários incondicionalmente.

**Mudança no harness:** a seed virou idempotente — `upsert` para os usuários e guarda de contagem para os chamados — e o `up.sh` passa a rodá-la sempre, sem duplicar nada.

**Commit:** `b796799`

## 2. A documentação mandava rodar um comando que não existe

**O que aconteceu:** o `CLAUDE.md` e o `README` pediam `npm run migrate`, que não existe no `package.json`; o comando correto é `npx prisma migrate deploy`.

**Mudança no harness:** o `up.sh` faz as migrations sozinho e o `AGENTS.md` só cita comandos que existem e funcionam.

**Commit:** `23e883f`

## 3. Duas cópias colidiam em endereços fixos

**O que aconteceu:** a porta da API (4000), a do front (5173), o CORS (`localhost:5173`), o banco (`balcao`) e a pasta de anexos (`/tmp/balcao/uploads`) eram fixos; a segunda worktree colidia em todos.

**Mudança no harness:** identidade por cópia (`scripts/instance.sh` deriva portas, banco e anexos do caminho absoluto) e configuração explícita de `CORS_ORIGIN`, `FRONT_PORT` e `UPLOAD_DIR`.

**Commit:** `23e883f`

## 4. Centralizar o `process.env` derrubou os testes unitários

**O que aconteceu:** ao mover `process.env` para `config/env.ts`, o `schema.parse` passou a exigir `DATABASE_URL`, que não existe no ambiente de teste — os testes unitários quebravam no import.

**Mudança no harness:** `DATABASE_URL` ganhou default vazio e o gate G3 (testes) passou a rodar em todo commit, pegando esse tipo de regressão.

**Commit:** `b796799`

## 5. Import circular entre serviços

**O que aconteceu:** `ticket-service` e `notification-service` se importavam mutuamente.

**Mudança no harness:** a regra G9 detecta ciclos e `formatTicketRef` foi movido para `utils/ticket-ref.ts`, quebrando o ciclo.

**Commit:** `b796799`

## 6. A instalação do hook quebrava em worktree

**O que aconteceu:** o `up.sh` copiava o hook para `.git/hooks/pre-commit`, mas num `git worktree` o `.git` é um arquivo (não uma pasta), então a instalação falhava e a subida da segunda cópia abortava.

**Mudança no harness:** o `up.sh` passou a usar `git rev-parse --git-path hooks`, que resolve o diretório de hooks correto tanto no repositório principal quanto em worktrees.

**Commit:** `6aebb4e`
