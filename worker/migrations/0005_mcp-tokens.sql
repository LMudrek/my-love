-- 0005_mcp-tokens.sql — token MCP escopado, revogável e de validade
-- fixa curta (fase de endurecimento do MCP, REQ-HARD-10).
--
-- ADITIVA: tabela nova, nenhuma existente alterada, nenhuma linha
-- reescrita. Worker antigo ignora a tabela; rollback do Worker não
-- exige desfazer a migração. Aplicar antes do Worker novo no mesmo
-- job de deploy (`deploy.yml` já faz migrações antes do deploy) —
-- Worker novo sem esta tabela quebraria a auth do /mcp.
--
-- Só o SHA-256 hex do token inteiro (com prefixo `mcp_`) fica em
-- repouso, como o token de membro: dump do D1 não entrega token
-- utilizável (256 bits não se força a partir do hash). `scopes` é
-- lista separada por vírgula validada na emissão (`leitura`,
-- `escrita`); na leitura, valor desconhecido ou vazio = nenhum
-- escopo (fail-closed no Worker).
CREATE TABLE IF NOT EXISTS mcp_tokens (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  person TEXT NOT NULL CHECK (person IN ('leonardo', 'julia')),
  label TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mcp_tokens_couple
  ON mcp_tokens (couple_id, person);
CREATE INDEX IF NOT EXISTS idx_mcp_tokens_expires
  ON mcp_tokens (expires_at);
-- token_hash já é UNIQUE: o SQLite cria o índice, como em
-- couple_members (verificado na migração 0003).
