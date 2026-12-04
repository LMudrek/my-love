-- Central do Casal — D1 (SQLite)
-- Aplicar com: npx wrangler d1 migrations apply central-do-casal --local
-- e depois sem --local (ver worker/README.md).

CREATE TABLE IF NOT EXISTS couples (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS couple_members (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  person TEXT NOT NULL CHECK (person IN ('leonardo', 'julia')),
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  UNIQUE (couple_id, person)
);

-- Títulos e rolês: o item inteiro vai em `data` (JSON, espelho do
-- TitleItem/RoleItem do Angular); id + updated_at servem ao merge.
CREATE TABLE IF NOT EXISTS titles (
  id TEXT NOT NULL,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (id, couple_id)
);
CREATE INDEX IF NOT EXISTS idx_titles_couple ON titles (couple_id, updated_at);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT NOT NULL,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (id, couple_id)
);
CREATE INDEX IF NOT EXISTS idx_roles_couple ON roles (couple_id, updated_at);

-- Tombstones: sem eles, um item apagado ressuscita no merge.
CREATE TABLE IF NOT EXISTS deleted (
  id TEXT NOT NULL,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  kind TEXT NOT NULL CHECK (kind IN ('title', 'role')),
  deleted_at INTEGER NOT NULL,
  PRIMARY KEY (id, couple_id, kind)
);

-- Rate limit simples para tentativas de entrar com código.
CREATE TABLE IF NOT EXISTS join_attempts (
  code TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);
