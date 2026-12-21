/**
 * Rate limit por IP (T23 — REQ-SEC-01, REQ-SEC-03; AD-015).
 *
 * Reaproveita a tabela `join_attempts` (0001) em vez de criar outra:
 * ela já é um contador por chave + janela (`code` é a chave, `failures`
 * o contador, `window_start` o início da janela). As chaves de rate
 * limit levam prefixo (`create|`, `join-global|`) para nunca colidirem
 * com as chaves por (código, IP) do join (`<code>|<ip>`).
 *
 * Limites (AD-015 — o de creates é 50/hora/IP, NÃO 5: a própria suíte
 * de contrato cria ~20 centrais por execução; com 5/hora ela quebraria
 * a si mesma no 6º create e travaria o CI. Com 50/hora, duas execuções
 * da suíte na mesma hora a partir do mesmo IP ainda cabem, e um
 * abusador a 50/hora faz 1200 creates/dia = 2400 escritas, 2,4% da
 * quota de 100 mil/dia — o loop barato continua bloqueado):
 * - `POST /api/couple`: 50 creates por IP por hora → 429 no 51º.
 * - `POST /api/couple/join` (global): 30 tentativas por IP por 10 min
 *   → 429 na 31ª, independente do código (o limite atual por
 *   (código, IP), 10 falhas/10 min, continua valendo em paralelo).
 *
 * `checkRateLimit` CONTA a tentativa (incrementa o contador) e devolve
 * `true` se ela cabe no orçamento, `false` se estourou — chamar ANTES
 * de executar a operação, e só para tentativas com formato válido
 * (400 não é tentativa).
 */

export const CREATE_LIMIT_PER_HOUR = 50;
export const CREATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const JOIN_GLOBAL_LIMIT_PER_10_MIN = 30;
export const JOIN_GLOBAL_WINDOW_MS = 10 * 60 * 1000;

/** Interface mínima do D1 que o contador precisa (estrutural — o
 * `D1Database` do Worker a satisfaz sem importar nada daqui). */
export interface RateLimitDb {
  prepare(sql: string): {
    bind(...args: unknown[]): {
      first<T>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
}

export async function checkRateLimit(
  db: RateLimitDb,
  key: string,
  maxAttempts: number,
  windowMs: number,
  now: number = Date.now(),
): Promise<boolean> {
  const row = await db
    .prepare('SELECT failures, window_start AS windowStart FROM join_attempts WHERE code = ?')
    .bind(key)
    .first<{ failures: number; windowStart: number }>();
  if (row && row.failures >= maxAttempts && now - row.windowStart < windowMs) {
    return false;
  }
  if (!row || now - row.windowStart >= windowMs) {
    await db
      .prepare(
        'INSERT INTO join_attempts (code, failures, window_start) VALUES (?, 1, ?) ' +
          'ON CONFLICT(code) DO UPDATE SET failures = 1, window_start = excluded.window_start',
      )
      .bind(key, now)
      .run();
  } else {
    await db
      .prepare('UPDATE join_attempts SET failures = failures + 1 WHERE code = ?')
      .bind(key)
      .run();
  }
  return true;
}

/**
 * Limites do MCP (REQ-MCP-16), na mesma tabela e pelo mesmo
 * `checkRateLimit`: escrita de dados e código novo por central,
 * leitura por central, protocolo sem credencial por IP. Criar/entrar
 * reusam os limites e as chaves do REST (create|/join-global|/<code>|),
 * para o MCP não virar desvio do limite.
 */
export const MCP_WRITE_LIMIT_PER_HOUR = 300;
export const MCP_READ_LIMIT_PER_HOUR = 600;
export const MCP_CODE_LIMIT_PER_HOUR = 10;
export const MCP_PROTOCOL_LIMIT_PER_HOUR = 300;
export const MCP_LIMIT_WINDOW_MS = 60 * 60 * 1000;
