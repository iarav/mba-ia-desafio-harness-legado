# Balcão

Central de chamados da empresa. Clientes abrem chamados, uma IA faz a triagem em segundo plano, atendentes respondem e resolvem, e o admin acompanha as estatísticas. Três partes: a API (Express + Prisma + Postgres), o worker de triagem e o front (React + Vite).

## Pré-requisitos

- Node.js 22 ou superior
- Docker com `docker compose`

## Como rodar

Um comando sobe tudo a partir de um clone limpo:

```bash
./up.sh
```

Ele instala as dependências, sobe o Postgres, roda as migrations e a seed, e coloca no ar a API, o worker e o front. Ao final, imprime os endereços **desta cópia**:

```
  API:      http://localhost:<porta>
  Front:    http://localhost:<porta>
  Banco:    balcao_<id> (Postgres local na porta 5432)
  Anexos:   /tmp/balcao/uploads_<id>
```

Rodar `./up.sh` de novo, sem derrubar, funciona (não duplica a seed nem os processos).

Para derrubar tudo desta cópia (sem afetar outras):

```bash
./down.sh
```

Para rodar os gates:

```bash
./gates.sh
```

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

A IA roda em modo fake por padrão (`AI_MODE=fake`), sem chave nenhuma.

## Gates

Um único comando (`./gates.sh`) roda todas as verificações, sem parar na primeira falha, e termina com uma linha por violação no formato `ID arquivo`. Ele sai com código diferente de zero se qualquer regra falhar.

| ID | Invariante | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` |
| G2 | Lint sem erro/sem warning (variável/import sem uso e `any`) | ESLint |
| G3 | Testes unitários da API passam | Vitest |
| G4 | `http/` não importa `@prisma/client` nem `repositories/` | `scripts/gates.mjs` |
| G5 | `process.env`/`import.meta.env` só em `config/` | `scripts/gates.mjs` |
| G6 | `services/` não importa `express`, `multer` nem `http/` | `scripts/gates.mjs` |
| G7 | `openai` só em `integrations/` | `scripts/gates.mjs` |
| G8 | `web/` não importa `api/` | `scripts/gates.mjs` |
| G9 | Nenhum import circular | `scripts/gates.mjs` |
| G10 | Nenhum arquivo/export/dependência sem uso | `scripts/gates.mjs` |
| R1 | `repositories/` não importa `services/`, `http/`, `integrations/`, `jobs/` nem `utils/` | `scripts/gates.mjs` |
| R2 | `domain/` não importa nada fora de `domain/` | `scripts/gates.mjs` |

O `scripts/gates.mjs` implementa as regras de arquitetura (G4–G10, R1 e R2) analisando os imports e resolvendo caminhos, então pega qualquer forma do mesmo erro, não só um arquivo específico.

### Regras próprias (exemplos de violação)

**R1 — repositório não importa camadas acima.** `repositories/` fica na borda do banco e não deve conhecer regra de negócio nem HTTP. O exemplo planta um repositório importando um serviço:

```bash
cp regras-proprias/R1-repositorio-importa-servico/arquivos/api/src/repositories/relatorio-servico.ts.modelo \
   api/src/repositories/relatorio-servico.ts
./gates.sh   # sai com R1 api/src/repositories/relatorio-servico.ts
rm api/src/repositories/relatorio-servico.ts
```

**R2 — domínio não importa nada fora de `domain/`.** `domain/` é a camada mais interna e não pode depender de utilitários, repositórios ou HTTP. O exemplo planta um arquivo de domínio importando um utilitário:

```bash
cp regras-proprias/R2-domain-importa-externo/arquivos/api/src/domain/calculadora.ts.modelo \
   api/src/domain/calculadora.ts
./gates.sh   # sai com R2 api/src/domain/calculadora.ts
rm api/src/domain/calculadora.ts
```

## Decisões

- **Isolamento das cópias.** Cada worktree deriva do próprio caminho absoluto (via `scripts/instance.sh`) um id e um offset, que determinam as portas da API e do front, o nome do banco e a pasta de anexos. O Postgres é compartilhado (um único container, porta 5432) e cada cópia usa uma base própria. O CORS (`CORS_ORIGIN`) e a porta do front (`FRONT_PORT`) são configuráveis.
- **Violações corrigidas.** O código trazia `any` espalhado, rotas lendo o Prisma e o OpenAI direto, serviços importando `express`/`http`, `process.env` fora de `config/`, o front importando tipos da API, um import circular entre `ticket-service` e `notification-service` e código morto (`legacy-sla.ts`, `calculateSlaDeadline`, dependências `lodash` e `axios`). Tudo foi corrigido sem mudar a API (a suíte caixa-preta continua passando).
- **Documentação para agentes.** O `CLAUDE.md` aponta para o `AGENTS.md`, que é o índice enxuto (subir/derrubar/gates, contas, camadas). O detalhe fica no `scripts/gates.mjs` e no `docs/incidentes.md`.

## Registro de incidentes

Veja [`docs/incidentes.md`](docs/incidentes.md).
