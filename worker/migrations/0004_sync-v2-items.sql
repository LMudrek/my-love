-- 0004_sync-v2-items.sql — SyncStateV2 (F3): módulos novos da paridade
-- (agenda, casamento, fornecedores, viagens, renda, gastos, desejos,
-- mercado) numa tabela genérica `items`, e tombstones com kinds novos.
--
-- ADITIVA e retrocompatível: títulos/rolês ficam nas tabelas atuais,
-- intocados; nenhuma linha existente é apagada ou reescrita (a tabela
-- `deleted` é recriada copiando todas as linhas, porque o SQLite não
-- altera CHECK). Cliente antigo continua sincronizando: o Worker trata
-- coleção ausente no PUT como "sem opinião" e preserva os módulos
-- novos; o GET passa a trazer as coleções novas e o front antigo as
-- ignora.
--
-- Aplicar junto com o Worker novo, no mesmo job de deploy
-- (`deploy.yml` já faz migrações antes do `wrangler deploy`).

CREATE TABLE IF NOT EXISTS items (
  id TEXT NOT NULL,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  area TEXT NOT NULL CHECK (area IN (
    'agenda', 'wedding', 'vendors', 'trips',
    'incomes', 'expenses', 'wishes', 'market'
  )),
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (id, couple_id)
);
CREATE INDEX IF NOT EXISTS idx_items_couple_area ON items (couple_id, area);

-- Tombstones com kinds estendidos: recria preservando as linhas.
CREATE TABLE IF NOT EXISTS deleted_new (
  id TEXT NOT NULL,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  kind TEXT NOT NULL CHECK (kind IN (
    'title', 'role', 'agenda', 'wedding', 'vendor',
    'trip', 'income', 'expense', 'wish', 'market'
  )),
  deleted_at INTEGER NOT NULL,
  PRIMARY KEY (id, couple_id, kind)
);
INSERT OR IGNORE INTO deleted_new (id, couple_id, kind, deleted_at)
  SELECT id, couple_id, kind, deleted_at FROM deleted;
DROP TABLE deleted;
ALTER TABLE deleted_new RENAME TO deleted;
