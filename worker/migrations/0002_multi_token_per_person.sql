-- 0002_multi_token_per_person.sql — B5
-- Permitir vários tokens por pessoa (um por aparelho). Antes, o
-- UNIQUE(couple_id, person) fazia o join num 2º aparelho com a mesma
-- person invalidar o token do 1º (upsert ON CONFLICT no join trocava o
-- token_hash). O 1º aparelho passava a receber 401 para sempre, sem aviso.
-- A migração recria a tabela sem o UNIQUE; o join passa a fazer INSERT
-- simples (ver src/index.ts). Tokens antigos continuam válidos.
--
-- PENDENTE DE DEPLOY: aplicar com `npm run db:migrate` (remoto) e
-- republicar o Worker (`npm run deploy`). Até lá, o Worker live ainda
-- tem o comportamento antigo — ver o teste de contrato marcado como
-- pendente de deploy em app/test/contract/worker.test.mjs.
CREATE TABLE IF NOT EXISTS couple_members_new (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  person TEXT NOT NULL CHECK (person IN ('leonardo', 'julia')),
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO couple_members_new (id, couple_id, person, token_hash, created_at)
  SELECT id, couple_id, person, token_hash, created_at FROM couple_members;
DROP TABLE couple_members;
ALTER TABLE couple_members_new RENAME TO couple_members;
