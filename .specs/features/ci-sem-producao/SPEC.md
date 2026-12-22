# CI sem consumir produção — spec (21/12/2026)

Pedido de Leonardo: tirar o máximo possível da CI para não consumir
quota Cloudflare/D1 nem minutos. Forense do estouro de 21/12: 145
runs num dia; cada push duplicava CI (push + pull_request) e cada
run executava contrato live + E2E Playwright contra o Worker de
produção.

## Requisitos

- REQ-CI-01: um push = um run de CI (gatilho só push, concurrency
  cancela run anterior da branch); check exigido da main preservado.
- REQ-CI-02: gate de PR (ci + e2e) com ZERO request a produção:
  contrato e E2E contra Worker real local (D1 falso, migrações
  reais); nenhum comando padrão (`npm test`) toca produção.
- REQ-CI-03: contrato live só manual/explícito
  (`npm run test:contract:live`); provas só-de-produção (ETag fraco
  da borda, CORS/Origin publicados) no sintético pós-deploy/agendado.
- REQ-CI-04: doc-only não roda suíte pesada nem deploy/sintético,
  sem travar o check exigido.
- REQ-CI-05: deploy do Worker só quando `worker/**` muda; sintético
  pós-merge só quando algo publicável muda; cache npm/Playwright.
- REQ-CI-06: cobertura preservada — mesmos testes, mesmos asserts;
  local ganha os que pulavam (segurança com banco, rate limit exato).

## Entrega com quota bloqueada

D1 bloqueado até 22/12 21h -03: PR aberto e CI verde sem tocar
produção é a prova da fase; merge só pós-reset (deploy+sintético
falhariam por quota, alerta falso).
