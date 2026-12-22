-- 0006_performance-quota.sql — fase performance/quota (incidente
-- 21/12/2026: D1 bateu 100% dos 5M rows_read/dia do free tier).
--
-- ADITIVA: nenhuma linha reescrita ou apagada. Worker antigo ignora
-- coluna e índices novos; rollback do Worker não exige desfazer.
-- Aplicar antes do Worker novo no mesmo job de deploy (`deploy.yml`
-- já faz migrações antes do `wrangler deploy`) — o Worker novo lê
-- `sync_version` na auth e quebraria sem a coluna.
--
-- 1) `deleted` não tinha índice por couple_id (PK é
--    (id, couple_id, kind)): todo pull/push/leitura MCP fazia SCAN
--    dos tombstones de TODAS as centrais — inclusive as descartáveis
--    de CI/contrato/E2E/sintético, que nunca são apagadas e só
--    acumulam. O índice cobre o SELECT do readState pelo prefixo e
--    já entrega ordenado por deleted_at.
CREATE INDEX IF NOT EXISTS idx_deleted_couple
  ON deleted (couple_id, deleted_at);

-- 2) Versão de sync por central, para o pull condicional
--    (ETag/If-None-Match → 304 sem readState). Sobe só quando uma
--    escrita muda o estado (writeStateDiff, caminho único do PUT e
--    das escritas MCP); começa em 0 para toda central existente —
--    cliente novo sem versão faz pull completo e aprende a versão
--    no ETag da resposta.
ALTER TABLE couples ADD COLUMN sync_version INTEGER NOT NULL DEFAULT 0;

-- 3) Limpeza oportunista de contador de rate limit vencido
--    (join_attempts): a chave é o PK, mas apagar por window_start
--    sem índice varreria a tabela. Contador vencido já é tratado
--    como janela nova pelo upsert — apagar não muda decisão.
CREATE INDEX IF NOT EXISTS idx_join_attempts_window
  ON join_attempts (window_start);
