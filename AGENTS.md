# AGENTS.md

Balcão: central de chamados. API (Express + Prisma + Postgres), worker de triagem e front (React + Vite).

## Subir, derrubar e gates

- `./up.sh` — sobe banco, API, worker e front a partir de um clone limpo. Idempotente.
- `./down.sh` — derruba tudo desta cópia.
- `./gates.sh` — roda as regras (G1–G10 + R1/R2) e falha se alguma violar.

A subida imprime API, front, banco e pasta de anexos desta cópia. Duas cópias (worktrees) rodam em paralelo, cada uma com portas, banco e anexos derivados do próprio caminho. O hook de pre-commit roda os gates antes de cada commit.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Camadas (api/src)

- `http/` não importa `@prisma/client` nem `repositories/` (G4).
- `services/` não importa `express`, `multer` nem `http/` (G6).
- `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` (G5).
- `repositories/` não importa `services/`, `http/`, `integrations/`, `jobs/` nem `utils/` (R1).
- `domain/` não importa nada fora de `domain/` (R2).

## Onde está o detalhe

- `README.md` — pré-requisitos, comandos, gates e decisões.
- `scripts/gates.mjs` — implementação de cada regra.
- `docs/incidentes.md` — erros reais e o que mudou no harness.
- `kit-gates/` — como validar os gates contra violações plantadas.
