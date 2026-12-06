-- 0003_token-expiry.sql — expiração de token (90 dias deslizante) e de
-- código de convite (7 dias). Base da T22 (REQ-SEC-02, REQ-SEC-07,
-- REQ-SEC-08): o Worker passa a rejeitar token expirado (401), renovar
-- `expires_at` a cada uso autenticado e registrar `last_seen_at` +
-- `last_ip` por membro. `revoked_at` é capacidade futura — nenhum
-- endpoint a escreve nesta evolução (o "sair da central" continua só
-- local, por decisão do Leonardo em 06/12/2026).
--
-- Aplicar junto com o Worker novo, no mesmo job de deploy
-- (`deploy-worker.yml` já faz isso). Ordem inversa (Worker novo sem a
-- migração) quebra o `authCouple` (colunas inexistentes).

ALTER TABLE couple_members ADD COLUMN expires_at INTEGER;
ALTER TABLE couple_members ADD COLUMN revoked_at INTEGER;
ALTER TABLE couple_members ADD COLUMN last_seen_at INTEGER;
ALTER TABLE couple_members ADD COLUMN last_ip TEXT;
ALTER TABLE couples ADD COLUMN code_expires_at INTEGER;

-- Backfill: tokens existentes expiram 90 dias após a criação
-- (90 * 24 * 3600 * 1000 = 7776000000 ms).
UPDATE couple_members SET expires_at = created_at + 7776000000 WHERE expires_at IS NULL;

-- Backfill: códigos existentes expiram 7 dias a partir de AGORA
-- (7 * 24 * 3600 * 1000 = 604800000 ms). NÃO é created_at + 7d: isso
-- expiraria na hora códigos antigos ainda em uso pelo casal.
UPDATE couples
SET code_expires_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 + 604800000
WHERE code_expires_at IS NULL;

-- Índice em token_hash: NÃO criado aqui — a coluna já é UNIQUE
-- (0001) e o SQLite cria o índice automaticamente para colunas UNIQUE.
-- Verificado no D1 local: `sqlite_autoindex_couple_members_2` cobre
-- `token_hash` (o `_1` é o PRIMARY KEY `id`).
