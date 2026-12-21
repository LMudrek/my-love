# Test as Code — SPEC (E2E MCP + estratégia de testes documentada)

Método TLC Spec Driven: Specify → Design → Tasks → Execute.
Pedido de Leonardo (21/12/2026): aplicar E2E de testes usando o MCP,
documentar como test as code, contemplando o Playwright existente e
incrementando para o MCP. Base: main `b95c500` (PR #30), cópia local
conferida arquivo a arquivo contra o remoto (356/356 idênticos).
Sessão real do casal intocada sempre — teste só em central descartável.

## Estado atual (lido no código)

- **Unit** (`test/unit/*.test.mjs`, node:test): domínio/aplicação
  compilados + handlers MCP com fakes. Roda local e no CI.
- **BDD** (`test/bdd/`, runner próprio pt-BR): comportamento, MCP
  incluído, mas com estado em memória — não prova HTTP/SQL/auth reais.
- **Contrato** (`test/contract/`): fetch contra o Worker **live**
  (produção) no CI de PR, com probes de transição que pulam sozinhos
  contra Worker antigo. Prova o publicado, não o código do PR: um PR
  que quebra o Worker só reprova depois do deploy (ou no sintético).
  Consome quota/rate limit do IP do runner e já custou um PR corretivo
  (#30) por assert desatualizado atrás de skip.
- **E2E Playwright** (`test/e2e/`, CI-only): UI real contra Worker
  live, headers de produção, auditoria de layout com prints.
- **Sintético** (`test/synthetic/`): pós-deploy só site (leitura);
  agendado 6 h também API + ciclo de token MCP. Pós-deploy não prova
  o MCP publicado.

## Lacuna

Não existe suíte ponta a ponta do **ciclo de vida do agente MCP**
(discover → criar → entrar → emitir token → CRUD → confirmado →
revogar → isolamento → interop com sync) rodando contra o código do
PR, de forma determinística e sem quota. E a estratégia de testes
vive espalhada (README, comentários de workflow, specs) — sem um
documento único que diga o que cada camada prova, onde roda e como
adicionar teste.

## Escopo

Dentro:

1. **Cliente MCP de teste** enxuto e tipado (JSON-RPC sobre HTTP, sem
   dependência nova) em `test/support/`, reusado por E2E MCP,
   contrato e smoke — consolida os `rpc()` duplicados dos contratos.
2. **Worker local de teste**: o Worker real (`worker/src/index.ts`)
   servido em processo Node, com D1 falso sobre `node:sqlite`
   aplicando as migrações reais. Sem wrangler, sem rede, sem quota.
3. **Suíte E2E MCP** (`test/e2e-mcp/`, node:test) contra o Worker
   local, no gate de PR (`npm test`): ciclo de vida completo do
   agente, CRUD das coleções, casamento_resumo, confirmado/preview,
   escopo, revogação, erros genéricos, isolamento, interop
   MCP ↔ `/api/sync` nos dois sentidos.
4. **BDD pt-BR** conciso do ciclo E2E (poucos cenários, passos sobre o
   cliente + Worker local).
5. **Smoke MCP de produção** pós-deploy (junto do sintético, central
   descartável, ~1 create) + no agendado.
6. **TESTING.md**: estratégia completa e honesta (camadas, o que
   provam/não provam, onde rodam, comandos, tempos medidos, regras
   da casa, como adicionar, como ler falha). Link no README e MCP.md.
7. Remover skips de transição já seguros (declare no PR): probes
   HAS_MCP/HAS_HARDENING dos contratos MCP, skip 404 do ciclo MCP no
   sintético de API, `it.skip` de ordem estável (F6 já deployada).

Fora: mudar comportamento de produção; trocar o contrato live por
local (ele continua provando o publicado); E2E de UI novo; cobertura
de rate limit por estouro (segue em unit + `zz-rate-limit`).

## Riscos e disposição

- **D1 falso ≠ D1 real**: SQL é o mesmo (SQLite + migrações reais),
  mas limites da Cloudflare (CPU, batch, headers de borda, Browser
  Integrity Check) não são provados localmente — contrato live +
  smoke pós-deploy cobrem essa ponta. Declarado no TESTING.md.
- **Contrato sem probe de transição**: mudança futura que quebre
  compatibilidade MCP reprova o CI contra produção antes do deploy
  (deadlock conhecido). Mitigação documentada: mudança incompatível
  reintroduz probe na mesma PR, como nas fases anteriores.
- **Smoke pós-deploy cria central**: 1 create/merge + 4/dia no
  agendado, desprezível no limite de 50/h/IP; credenciais descartadas
  no fim do processo, nada é impresso.
