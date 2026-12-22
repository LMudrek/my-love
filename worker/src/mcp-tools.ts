/**
 * Handlers das 9 tools MCP (REQ-MCP-10..29), com dependências injetadas:
 * núcleos de criar/entrar/código e auth do Worker, leitura/merge/escrita
 * do sync, sanitizadores, rate limit, relógio e gerador de id. Nenhuma
 * tool escreve direto em tabela: toda escrita passa pelo mesmo caminho
 * do PUT (readState → mutação de um item → SANITIZERS → mergeStates →
 * writeStateDiff), filtrado pelo couple_id resolvido do token.
 */

import {
  COLLECTION_KEYS,
  FIELDS,
  collectionDef,
  toolDef,
  validateCampos,
  type CollectionKey,
  type Person,
} from './mcp-catalog.ts';
import { MAX_FUTURE_SKEW_MS } from './validation.ts';
import {
  editRequiresConfirmation,
  hasScope,
  isMcpTokenFormat,
  looksLikeMcpToken,
  requiredScopeForTool,
  type McpScope,
} from './mcp-token.ts';
import type { AuthKind } from './observability.ts';
import {
  MCP_CODE_LIMIT_PER_HOUR,
  MCP_PROTOCOL_LIMIT_PER_HOUR,
  MCP_READ_LIMIT_PER_HOUR,
  MCP_WRITE_LIMIT_PER_HOUR,
} from './rate-limit.ts';

export {
  MCP_CODE_LIMIT_PER_HOUR,
  MCP_PROTOCOL_LIMIT_PER_HOUR,
  MCP_READ_LIMIT_PER_HOUR,
  MCP_WRITE_LIMIT_PER_HOUR,
};

export interface SyncItem {
  id: string;
  createdAt: number;
  updatedAt?: number;
  wantedBy?: string[];
  wantedAt?: Record<string, number>;
  ratingLeonardo?: number;
  ratingJulia?: number;
  fieldAt?: Record<string, number>;
  [key: string]: unknown;
}

export interface Tombstone {
  id: string;
  kind: string;
  deletedAt: number;
}

export type SyncState = Record<CollectionKey, SyncItem[]> & { deleted: Tombstone[] };

export function emptySyncState(): SyncState {
  return {
    titles: [],
    roles: [],
    agenda: [],
    wedding: [],
    vendors: [],
    trips: [],
    incomes: [],
    expenses: [],
    wishes: [],
    market: [],
    deleted: [],
  };
}

/** Resultado estruturado de um núcleo (criar/entrar/código). */
export interface CoreResult {
  status: number;
  /** 'ok' | 'invalid' | 'not_found' | 'rate_limited' | 'conflict' | 'error' */
  kind: 'ok' | 'invalid' | 'not_found' | 'rate_limited' | 'conflict' | 'error';
  data?: Record<string, unknown>;
}

/** Token MCP resolvido da linha do D1 (REQ-HARD-15): pessoa e escopos
 * vêm da linha, nunca de argumento. */
export interface McpTokenAuth {
  coupleId: string;
  person: Person;
  scopes: ReadonlySet<McpScope>;
  tokenId: string;
}

export interface McpDeps {
  /** Bootstrap MCP: o núcleo emite também o token MCP (REQ-HARD-21). */
  createCouple(person: unknown, ip: string): Promise<CoreResult>;
  joinCouple(code: unknown, person: unknown, ip: string): Promise<CoreResult>;
  regenerateCode(coupleId: string): Promise<CoreResult>;
  /** Token de membro → membro; renova o token (deslizante) igual ao
   * REST. Aceito no /mcp só durante a janela de deprecação
   * (REQ-HARD-19/20). */
  authMember(
    token: string,
    ip: string,
  ): Promise<{ coupleId: string; person: Person } | null>;
  /** Token MCP → linha (casal, pessoa, escopos); expirado/revogado/
   * inexistente = null, indistinguível (REQ-HARD-04/08). */
  authMcpToken(token: string): Promise<McpTokenAuth | null>;
  readState(coupleId: string): Promise<SyncState>;
  mergeStates(local: SyncState, remote: SyncState): SyncState;
  writeStateDiff(coupleId: string, before: SyncState, after: SyncState): Promise<boolean>;
  sanitize(collection: CollectionKey, item: unknown): SyncItem | null;
  /** Conta a tentativa; false = estourou o limite. */
  checkRateLimit(key: string, maxAttempts: number, windowMs: number): Promise<boolean>;
  now(): number;
  newId(): string;
  /** Hoje (AAAA-MM-DD) no fuso do casal, para dias/prazos. */
  today(): string;
}

export interface ToolCallContext {
  /** Header Authorization cru (null se ausente). */
  authorization: string | null;
  /**
   * Headers alternativos de API key crus (`x-api-key`, `api-key`), na
   * ordem em que foram lidos; null = ausente. Conectores genéricos
   * (ex.: conector personalizado do Muse com placement
   * custom_header) podem entregar a credencial aqui em vez de
   * Authorization — mesma validação, mesmo escopo, mesmo limite.
   */
  apiKeyHeaders?: ReadonlyArray<string | null>;
  ip: string;
}

export type ToolOutcome = (
  | { kind: 'ok'; structured: Record<string, unknown> }
  | { kind: 'tool_error'; message: string }
  | { kind: 'scope_denied'; message: string }
  | { kind: 'unauthorized' }
  | { kind: 'rate_limited' }
  | { kind: 'protocol_error'; code: number; message: string }
  | { kind: 'internal' }
) & {
  /** Credencial que autenticou a chamada (log, REQ-HARD-31). */
  authKind?: AuthKind;
};

const HOUR_MS = 60 * 60 * 1000;

const TOKEN_AVICE =
  'Configure o mcpToken como header Authorization: Bearer <token> do cliente MCP: ele é ' +
  'escopado (leitura+escrita), vale 30 dias fixos e pode ser revogado na faixa Central ' +
  'do app. Não repita token em conversa e não o envie a outro destino; os argumentos ' +
  'mcpToken/memberToken são só fallback para cliente sem header customizado. O ' +
  'memberToken, quando presente, é legado em deprecação — não o configure no cliente.';
const CODE_AVICE =
  'Compartilhe o código só com a outra pessoa da central; ele expira em 7 dias e gerar ' +
  'um novo invalida este. Não repita token nem código em conversa nem envie a outro destino.';

function toolError(message: string): ToolOutcome {
  return { kind: 'tool_error', message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneState(state: SyncState): SyncState {
  return JSON.parse(JSON.stringify(state)) as SyncState;
}

/** Item como a tool devolve: sem o ruído interno fieldAt (REQ-MCP-26). */
function publicItem(item: SyncItem): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...item };
  delete rest['fieldAt'];
  return rest;
}

function stamp(item: SyncItem): number {
  return item.updatedAt ?? item.createdAt;
}

/** Dias de calendário entre duas datas AAAA-MM-DD (espelho do domínio). */
export function daysRemaining(date: string, today: string): number {
  const toDays = (value: string): number => {
    const [y, m, d] = value.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  return toDays(date) - toDays(today);
}

// ---- Resumo do casamento: fórmulas espelhadas de domain/modules/wedding.ts
// (o Worker não importa o front — lint barra). Paridade número a número em
// test/unit/mcp-wedding-summary.test.mjs.

function vendorRemaining(vendor: SyncItem): number {
  return Math.max(0, ((vendor['totalBRL'] as number | null) ?? 0) - ((vendor['paidBRL'] as number | null) ?? 0));
}

export function casamentoResumo(
  vendors: SyncItem[],
  config: SyncItem | undefined,
  today: string,
): Record<string, unknown> {
  const closed = vendors.filter((v) => v['status'] === 'fechado');
  const quoting = vendors.filter((v) => v['status'] === 'cotando');
  const totalBRL = closed.reduce((sum, v) => sum + ((v['totalBRL'] as number | null) ?? 0), 0);
  const paidBRL = closed.reduce((sum, v) => sum + ((v['paidBRL'] as number | null) ?? 0), 0);
  const estimatedTotalBRL = (config?.['estimatedTotalBRL'] as number | null | undefined) ?? null;
  const estimatedClosed = closed.filter(
    (v) => v['estimatedBRL'] !== null && v['estimatedBRL'] !== undefined,
  );
  const estimatedClosedBRL = estimatedClosed.reduce(
    (sum, v) => sum + ((v['estimatedBRL'] as number | null) ?? 0),
    0,
  );
  const closedWithEstimateBRL = estimatedClosed.reduce(
    (sum, v) => sum + ((v['totalBRL'] as number | null) ?? 0),
    0,
  );
  const variancePercent =
    estimatedClosedBRL > 0
      ? ((closedWithEstimateBRL - estimatedClosedBRL) / estimatedClosedBRL) * 100
      : null;
  const date = (config?.['date'] as string | null | undefined) ?? null;
  return {
    weddingDate: date,
    weddingDaysRemaining: date !== null ? daysRemaining(date, today) : null,
    vendorsClosed: closed.length,
    vendorsQuoting: quoting.length,
    totalBRL,
    paidBRL,
    remainingBRL: Math.max(0, totalBRL - paidBRL),
    paidBy: {
      leonardoBRL: closed.reduce(
        (sum, v) => sum + ((v['paidByLeonardoBRL'] as number | null) ?? 0),
        0,
      ),
      juliaBRL: closed.reduce((sum, v) => sum + ((v['paidByJuliaBRL'] as number | null) ?? 0), 0),
      hasData: closed.some(
        (v) =>
          ((v['paidByLeonardoBRL'] as number | null) ?? 0) > 0 ||
          ((v['paidByJuliaBRL'] as number | null) ?? 0) > 0,
      ),
    },
    estimate: {
      estimatedTotalBRL,
      closedBRL: totalBRL,
      paidBRL,
      closedPercent:
        estimatedTotalBRL !== null && estimatedTotalBRL > 0
          ? (totalBRL / estimatedTotalBRL) * 100
          : null,
      stillToCloseBRL:
        estimatedTotalBRL !== null && estimatedClosed.length > 0
          ? Math.max(0, estimatedTotalBRL - estimatedClosedBRL)
          : null,
      estimatedClosedBRL,
      variancePercent,
      paidPercent: totalBRL > 0 ? (paidBRL / totalBRL) * 100 : null,
    },
    budgetAlignment:
      variancePercent === null ? 'sem-estimativa' : variancePercent > 0.5 ? 'acima' : 'dentro',
    deadlines: closed
      .filter((v) => v['dueDate'] !== null && v['dueDate'] !== undefined && vendorRemaining(v) > 0)
      .map((v) => ({
        vendorId: v.id,
        name: v['name'] as string,
        dueDate: v['dueDate'] as string,
        remainingBRL: vendorRemaining(v),
        overdue: (v['dueDate'] as string) < today,
      }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
  };
}

// ---- Autenticação da chamada ----

type AuthResult =
  | {
      ok: true;
      coupleId: string;
      person: Person;
      authKind: 'member' | 'mcp';
      scopes: ReadonlySet<McpScope> | null;
      tokenId: string | null;
    }
  | { ok: false; outcome: ToolOutcome };

/**
 * Rejeição sem credencial válida conta no limite de protocolo por IP
 * (300/hora, REQ-MCP-16 emendado): credencial ausente, malformada,
 * divergente ou inexistente, tool desconhecida e bootstrap com forma
 * inválida. Estourou o limite, a rejeição vira 429 genérico em vez do
 * erro original — varredura bate no teto em vez de martelar o D1.
 */
async function protocolRejection(
  deps: McpDeps,
  ctx: ToolCallContext,
  outcome: ToolOutcome,
): Promise<ToolOutcome> {
  const within = await deps.checkRateLimit(
    `mcp-protocol|${ctx.ip}`,
    MCP_PROTOCOL_LIMIT_PER_HOUR,
    HOUR_MS,
  );
  return within ? outcome : { kind: 'rate_limited' };
}

/**
 * Credencial apresentada na chamada (REQ-HARD-16): header
 * `Authorization: Bearer` (preferido), headers alternativos
 * `x-api-key`/`api-key`, argumento `mcpToken` ou argumento legado
 * `memberToken` (que aceita qualquer uma das duas credenciais
 * durante a janela). Conectores genéricos nem sempre montam o
 * Authorization do jeito documentado: podem mandar o token puro no
 * Authorization, repetir o prefixo `Bearer` (usuário colou com
 * prefixo e o conector acrescentou outro) ou usar header de API
 * key. Normalizar o invólucro não afrouxa nada — o token extraído
 * passa pela mesma validação de formato/hash/escopo/limite.
 * Presentes com valores diferentes entre si = divergência: recusar,
 * nunca escolher em silêncio. Credencial presente mas malformada é
 * inválida (401 genérico, sem distinguir) — nunca ausência que
 * libera outra via. Token em query string continua recusado: URL
 * vaza em log de borda, histórico e referer.
 */
type PresentedCredential =
  | { state: 'none' }
  | { state: 'invalid' }
  | { state: 'presented'; token: string };

/** Extrai o token de um header cru, tolerando invólucro de conector. */
function headerToken(raw: string): string {
  let value = raw.trim();
  // Prefixo Bearer repetido (colado + acrescentado pelo conector).
  while (/^Bearer\s+/i.test(value)) value = value.replace(/^Bearer\s+/i, '').trim();
  // Sem prefixo: só aceita o formato inconfundível do token MCP ou
  // um valor único sem espaços (token de membro legado). Qualquer
  // outra coisa (ex.: "Token abc") é malformada, não ausência.
  if (value === '' || /\s/.test(value)) return '';
  return value;
}

function presentedCredential(
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): PresentedCredential {
  const values: string[] = [];
  if (ctx.authorization !== null) values.push(headerToken(ctx.authorization));
  for (const raw of ctx.apiKeyHeaders ?? []) {
    if (raw !== null) values.push(headerToken(raw));
  }
  for (const key of ['mcpToken', 'memberToken'] as const) {
    const value = args[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value === '') return { state: 'invalid' };
    values.push(value);
  }
  if (values.length === 0) return { state: 'none' };
  if (values.some((v) => v === '' || v !== values[0])) return { state: 'invalid' };
  return { state: 'presented', token: values[0] };
}

async function authenticate(
  deps: McpDeps,
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): Promise<AuthResult> {
  const unauthorized = async (): Promise<AuthResult> => ({
    ok: false,
    outcome: await protocolRejection(deps, ctx, { kind: 'unauthorized', authKind: 'none' }),
  });
  const presented = presentedCredential(args, ctx);
  if (presented.state !== 'presented') return unauthorized();
  const { token } = presented;
  // Roteamento por prefixo (REQ-HARD-01/14): `mcp_` só busca em
  // mcp_tokens; fora do formato é o mesmo 401 genérico, contando no
  // limite de protocolo. Sem prefixo é o caminho do token de membro,
  // aceito durante a janela de deprecação (REQ-HARD-19).
  if (looksLikeMcpToken(token)) {
    if (!isMcpTokenFormat(token)) return unauthorized();
    const mcp = await deps.authMcpToken(token);
    if (!mcp) return unauthorized();
    return {
      ok: true,
      coupleId: mcp.coupleId,
      person: mcp.person,
      authKind: 'mcp',
      scopes: mcp.scopes,
      tokenId: mcp.tokenId,
    };
  }
  const member = await deps.authMember(token, ctx.ip);
  if (!member) return unauthorized();
  return {
    ok: true,
    coupleId: member.coupleId,
    person: member.person,
    authKind: 'member',
    scopes: null,
    tokenId: null,
  };
}

async function checkLimit(
  deps: McpDeps,
  key: string,
  max: number,
): Promise<ToolOutcome | null> {
  const within = await deps.checkRateLimit(key, max, HOUR_MS);
  return within ? null : { kind: 'rate_limited' };
}

/** Argumentos de topo fora do schema da tool = erro de protocolo (-32602). */
function unknownArgError(
  toolName: string,
  args: Record<string, unknown>,
): ToolOutcome | null {
  const def = toolDef(toolName);
  if (!def) return null;
  const allowed = new Set<string>([...def.args, 'memberToken', 'mcpToken']);
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) {
      // Sem ecoar a chave recebida: lista só os argumentos aceitos,
      // que já são públicos no schema da tool.
      return {
        kind: 'protocol_error',
        code: -32602,
        message: `argumento não aceito nesta tool; aceitos: ${[...allowed].join(', ')}`,
      };
    }
  }
  return null;
}

function parseCollection(args: Record<string, unknown>): CollectionKey | ToolOutcome {
  const collection = args['collection'];
  if (typeof collection !== 'string' || !collectionDef(collection)) {
    return toolError(
      `campo "collection" inválido: esperado um de: ${COLLECTION_KEYS.join(', ')}. Nada foi escrito.`,
    );
  }
  return collection as CollectionKey;
}

function isOutcome(value: CollectionKey | ToolOutcome): value is ToolOutcome {
  return typeof value !== 'string';
}

/** Voto/nota: valida presença por coleção e devolve os valores ou erro. */
function parseVoteNote(
  collection: CollectionKey,
  args: Record<string, unknown>,
): { marcadoPorMim?: boolean; minhaNota?: number | null } | ToolOutcome {
  const result: { marcadoPorMim?: boolean; minhaNota?: number | null } = {};
  if (args['marcadoPorMim'] !== undefined) {
    if (collection !== 'titles' && collection !== 'roles') {
      return toolError(
        `campo "marcadoPorMim" só existe em titles e roles, não em "${collection}". Nada foi escrito.`,
      );
    }
    if (typeof args['marcadoPorMim'] !== 'boolean') {
      return toolError('campo "marcadoPorMim" inválido: esperado true ou false. Nada foi escrito.');
    }
    result.marcadoPorMim = args['marcadoPorMim'];
  }
  if (args['minhaNota'] !== undefined) {
    if (collection !== 'titles') {
      return toolError(
        `campo "minhaNota" só existe em titles, não em "${collection}". Nada foi escrito.`,
      );
    }
    const nota = args['minhaNota'];
    if (nota !== null && (typeof nota !== 'number' || !Number.isInteger(nota) || nota < 1 || nota > 5)) {
      return toolError(
        'campo "minhaNota" inválido: esperado inteiro de 1 a 5 ou null para limpar. Nada foi escrito.',
      );
    }
    result.minhaNota = nota as number | null;
  }
  return result;
}

function isVoteOutcome(
  value: { marcadoPorMim?: boolean; minhaNota?: number | null } | ToolOutcome,
): value is ToolOutcome {
  return 'kind' in value;
}

/**
 * Monta voto/nota no servidor a partir do item atual + pessoa do token:
 * a marcação e a nota da outra pessoa são preservadas como estão.
 * Devolve true se algo mudou.
 */
function applyVoteNote(
  item: SyncItem,
  person: Person,
  vote: { marcadoPorMim?: boolean; minhaNota?: number | null },
  now: number,
): boolean {
  let changed = false;
  if (vote.marcadoPorMim !== undefined) {
    const wantedBy = item.wantedBy ?? [];
    const has = wantedBy.includes(person);
    if (vote.marcadoPorMim && !has) {
      item.wantedBy = [...wantedBy, person];
      item.wantedAt = { ...(item.wantedAt ?? {}), [person]: now };
      changed = true;
    } else if (!vote.marcadoPorMim && has) {
      item.wantedBy = wantedBy.filter((p) => p !== person);
      item.wantedAt = { ...(item.wantedAt ?? {}), [person]: now };
      changed = true;
    }
  }
  if (vote.minhaNota !== undefined) {
    const field = person === 'leonardo' ? 'ratingLeonardo' : 'ratingJulia';
    if (vote.minhaNota === null) {
      if (item[field] !== undefined) {
        delete item[field];
        changed = true;
      }
    } else if (item[field] !== vote.minhaNota) {
      item[field] = vote.minhaNota;
      changed = true;
    }
  }
  return changed;
}

/** Invariantes do domínio que o sanitizador não cobre (nomeando o campo). */
function domainInvariantError(collection: CollectionKey, item: SyncItem): string | null {
  if (collection === 'vendors') {
    // null conta como 0 (lote corretivo): paidBRL=100 com
    // paidByLeonardoBRL=10000 e paidByJuliaBRL=null passava e o resumo
    // reportava quem-pagou absurdo, maior que o total pago.
    const paid = (item['paidBRL'] as number | null) ?? 0;
    const leo = (item['paidByLeonardoBRL'] as number | null) ?? 0;
    const julia = (item['paidByJuliaBRL'] as number | null) ?? 0;
    if (leo + julia > paid) {
      return 'campos "paidByLeonardoBRL" + "paidByJuliaBRL" não podem passar de "paidBRL". Nada foi escrito.';
    }
  }
  return null;
}

/**
 * Escreve um item pelo caminho do PUT e devolve o item final. O merge
 * roda como no PUT; depois o item alvo é forçado à forma sanitizada
 * exata — sem isso, limpar campo opcional de título/rolê (a chave some
 * do item) ou limpar a própria nota ressuscitaria no merge, que copia
 * a chave ausente do lado antigo. O estado mutado nasce do remoto lido
 * nesta chamada, então forçar o alvo não perde edição de ninguém.
 */
async function writeItem(
  deps: McpDeps,
  coupleId: string,
  remote: SyncState,
  collection: CollectionKey,
  item: SyncItem,
): Promise<SyncItem> {
  const mutated = cloneState(remote);
  const list = mutated[collection];
  const index = list.findIndex((i) => i.id === item.id);
  if (index >= 0) list[index] = item;
  else list.push(item);
  const merged = deps.mergeStates(mutated, cloneState(remote));
  const mergedList = merged[collection];
  const mergedIndex = mergedList.findIndex((i) => i.id === item.id);
  if (mergedIndex >= 0) mergedList[mergedIndex] = item;
  else mergedList.push(item);
  // Item (re)criado depois de apagado: o tombstone dele sai do estado.
  merged.deleted = merged.deleted.filter((d) => d.id !== item.id);
  await deps.writeStateDiff(coupleId, remote, merged);
  return item;
}

async function removeItem(
  deps: McpDeps,
  coupleId: string,
  remote: SyncState,
  collection: CollectionKey,
  item: SyncItem,
  now: number,
): Promise<void> {
  const def = collectionDef(collection);
  // Teto de futuro igual ao da sanitização: item legado com carimbo
  // envenenado não perpetua o veneno no tombstone.
  const deletedAt = Math.min(Math.max(now, stamp(item) + 1), now + MAX_FUTURE_SKEW_MS);
  const mutated = cloneState(remote);
  mutated[collection] = mutated[collection].filter((i) => i.id !== item.id);
  mutated.deleted = [
    ...mutated.deleted.filter((d) => !(d.id === item.id && d.kind === def?.kind)),
    { id: item.id, kind: def?.kind ?? collection, deletedAt },
  ];
  const merged = deps.mergeStates(mutated, cloneState(remote));
  await deps.writeStateDiff(coupleId, remote, merged);
}

/** Carimbo efetivo da edição: nunca atrás do item atual (relógio torto). */
function effectiveNow(deps: McpDeps, existing: SyncItem | undefined): number {
  const now = deps.now();
  if (!existing) return now;
  // Nunca atrás do item atual, mas com o teto de futuro da
  // sanitização: carimbo legado envenenado não se perpetua na edição.
  return Math.min(Math.max(now, stamp(existing) + 1), now + MAX_FUTURE_SKEW_MS);
}

interface BuildResult {
  item?: SyncItem;
  changed?: boolean;
  error?: string;
}

/**
 * Constrói o item final de adicionar/editar: patch validado sobre o
 * existente (ou padrões na criação), fieldAt só dos campos alterados
 * nos módulos, voto/nota da pessoa, sanitização como portão final.
 */
function buildItem(
  deps: McpDeps,
  collection: CollectionKey,
  existing: SyncItem | undefined,
  id: string,
  campos: unknown,
  vote: { marcadoPorMim?: boolean; minhaNota?: number | null },
  person: Person,
  mode: 'create' | 'edit',
): BuildResult {
  const validated = validateCampos(collection, campos, existing ? 'edit' : mode);
  if (validated.error) return { error: validated.error };
  const now = effectiveNow(deps, existing);
  const base: SyncItem = existing
    ? (JSON.parse(JSON.stringify(existing)) as SyncItem)
    : { id, createdAt: now, updatedAt: now };
  const def = collectionDef(collection);
  const changedFields: string[] = [];
  for (const [key, value] of Object.entries(validated.values)) {
    if (!Object.is(base[key], value)) changedFields.push(key);
    base[key] = value;
  }
  for (const key of validated.removeKeys) {
    if (base[key] !== undefined) changedFields.push(key);
    delete base[key];
  }
  if (collection === 'titles' || collection === 'roles') {
    if (!Array.isArray(base.wantedBy)) base.wantedBy = [];
  }
  const voteChanged = applyVoteNote(base, person, vote, now);
  if (
    vote.minhaNota !== undefined &&
    vote.minhaNota !== null &&
    base['status'] !== 'assistido'
  ) {
    return {
      error:
        'campo "minhaNota" só pode ser dado com status "assistido". ' +
        'Marque o título como assistido antes; nada foi escrito.',
    };
  }
  const invariant = domainInvariantError(collection, base);
  if (invariant) return { error: invariant };
  const changed = !existing || changedFields.length > 0 || voteChanged;
  if (existing && !changed) return { item: existing, changed: false };
  base.updatedAt = now;
  if (def?.module) {
    const fieldAt = { ...(base.fieldAt ?? {}) };
    const stampFields = existing
      ? changedFields
      : FIELDS[collection].map((f) => f.name);
    for (const field of stampFields) fieldAt[field] = now;
    base.fieldAt = fieldAt;
  }
  const clean = deps.sanitize(collection, base);
  if (!clean) {
    return {
      error:
        'o item não passou na validação do servidor e nada foi escrito. ' +
        'Confira os campos e tente de novo.',
    };
  }
  return { item: clean, changed: true };
}

// ---- Confirmação, simulação e conflito otimista (REQ-HARD-23..27) ----

/** Nome legível do item para o preview (título/nome/destino). */
function itemLabel(item: SyncItem): string {
  for (const key of ['title', 'name', 'destination']) {
    const value = item[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return item.id;
}

interface ConfirmationArgs {
  confirmado: boolean;
  simular: boolean;
  esperadoAtualizadoEm?: number;
}

/** Valida confirmado/simular/esperadoAtualizadoEm (tipos estritos). */
function parseConfirmationArgs(
  args: Record<string, unknown>,
): ConfirmationArgs | ToolOutcome {
  for (const key of ['confirmado', 'simular'] as const) {
    if (args[key] !== undefined && typeof args[key] !== 'boolean') {
      return toolError(`campo "${key}" inválido: esperado true ou false. Nada foi escrito.`);
    }
  }
  const esperado = args['esperadoAtualizadoEm'];
  if (
    esperado !== undefined &&
    (typeof esperado !== 'number' || !Number.isFinite(esperado) || esperado < 0)
  ) {
    return toolError(
      'campo "esperadoAtualizadoEm" inválido: esperado o updatedAt (número) lido em colecao_listar. Nada foi escrito.',
    );
  }
  return {
    confirmado: args['confirmado'] === true,
    simular: args['simular'] === true,
    esperadoAtualizadoEm: esperado as number | undefined,
  };
}

function isConfirmationOutcome(
  value: ConfirmationArgs | ToolOutcome,
): value is ToolOutcome {
  return 'kind' in value;
}

/**
 * Conflito otimista (REQ-HARD-27): o item mudou desde a leitura do
 * agente. Nada é escrito; o erro devolve o snapshot atual (sem
 * fieldAt) para reler e decidir com o humano.
 */
function conflictOutcome(
  collection: CollectionKey,
  existing: SyncItem,
  esperadoAtualizadoEm: number | undefined,
): ToolOutcome | null {
  if (esperadoAtualizadoEm === undefined) return null;
  if (stamp(existing) === esperadoAtualizadoEm) return null;
  return toolError(
    `conflito: o item "${itemLabel(existing)}" da coleção "${collection}" mudou desde a sua leitura ` +
      `(esperadoAtualizadoEm ${esperadoAtualizadoEm}, atual ${stamp(existing)}). Nada foi escrito. ` +
      'Releia o estado atual abaixo e decida com o humano antes de tentar de novo. ' +
      `Estado atual: ${JSON.stringify(publicItem(existing))}`,
  );
}

const CONFIRM_INSTRUCTION =
  'Nada foi escrito. Mostre este preview ao humano, peça a confirmação dele e só então ' +
  'repita a chamada com confirmado: true. (confirmado é fricção e auditoria: o servidor ' +
  'não prova que um humano confirmou.)';

/** Erro de confirmação ausente com preview (REQ-HARD-23). */
function confirmationRequired(preview: Record<string, unknown>): ToolOutcome {
  return toolError(
    `confirmação necessária: esta operação é destrutiva ou financeira. ${CONFIRM_INSTRUCTION} ` +
      `Preview: ${JSON.stringify(preview)}`,
  );
}

// ---- Tools ----

/**
 * Bootstrap (REQ-HARD-14b/21): credencial apresentada é ignorada para
 * autorizar — criar/entrar não exigem credencial — mas quem já
 * apresentou um token MCP nunca recebe token de membro de volta
 * (agente não ganha credencial total pelo bootstrap). Divergência
 * entre header e argumentos continua sendo 401 genérico.
 */
function bootstrapSuppressesMemberToken(
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): boolean | 'invalid' {
  const presented = presentedCredential(args, ctx);
  if (presented.state === 'invalid') return 'invalid';
  return presented.state === 'presented' && looksLikeMcpToken(presented.token);
}

function bootstrapStructured(
  data: Record<string, unknown>,
  person: unknown,
  suppressMemberToken: boolean,
): Record<string, unknown> {
  const structured: Record<string, unknown> = {
    ...data,
    person,
    aviso: TOKEN_AVICE,
  };
  if (suppressMemberToken) delete structured['memberToken'];
  return structured;
}

const BOOTSTRAP_CAP_MESSAGE =
  'esta pessoa já tem 10 tokens MCP ativos (teto por pessoa). Nada foi emitido: ' +
  'peça ao humano para revogar um token na faixa Central do app (seção Agentes (MCP)) ' +
  'e tente de novo.';

async function centralCriar(
  deps: McpDeps,
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): Promise<ToolOutcome> {
  const unknown = unknownArgError('central_criar', args);
  if (unknown) return protocolRejection(deps, ctx, unknown);
  const suppress = bootstrapSuppressesMemberToken(args, ctx);
  if (suppress === 'invalid') {
    return protocolRejection(deps, ctx, { kind: 'unauthorized', authKind: 'none' });
  }
  const result = await deps.createCouple(args['person'], ctx.ip);
  if (result.kind === 'rate_limited') return { kind: 'rate_limited' };
  if (result.kind === 'invalid') {
    return protocolRejection(
      deps,
      ctx,
      toolError('campo "person" inválido: esperado "leonardo" ou "julia".'),
    );
  }
  if (result.kind === 'conflict') return toolError(BOOTSTRAP_CAP_MESSAGE);
  if (result.kind !== 'ok' || !result.data) return { kind: 'internal' };
  return {
    kind: 'ok',
    authKind: 'none',
    structured: bootstrapStructured(result.data, args['person'], suppress),
  };
}

async function centralEntrar(
  deps: McpDeps,
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): Promise<ToolOutcome> {
  const unknown = unknownArgError('central_entrar', args);
  if (unknown) return protocolRejection(deps, ctx, unknown);
  const suppress = bootstrapSuppressesMemberToken(args, ctx);
  if (suppress === 'invalid') {
    return protocolRejection(deps, ctx, { kind: 'unauthorized', authKind: 'none' });
  }
  const result = await deps.joinCouple(args['code'], args['person'], ctx.ip);
  if (result.kind === 'rate_limited') return { kind: 'rate_limited' };
  if (result.kind === 'invalid') {
    // Forma inválida (person ou código malformado) não conta nos
    // limites do join, que só contam tentativa com formato válido —
    // conta aqui, no limite de protocolo. Person inválido pode ser
    // nomeado; código malformado cai no erro genérico.
    if (args['person'] !== 'leonardo' && args['person'] !== 'julia') {
      return protocolRejection(
        deps,
        ctx,
        toolError('campo "person" inválido: esperado "leonardo" ou "julia".'),
      );
    }
    return protocolRejection(
      deps,
      ctx,
      toolError('central não encontrada ou código expirado'),
    );
  }
  if (result.kind === 'not_found') {
    return toolError('central não encontrada ou código expirado');
  }
  if (result.kind === 'conflict') return toolError(BOOTSTRAP_CAP_MESSAGE);
  if (result.kind !== 'ok' || !result.data) return { kind: 'internal' };
  return {
    kind: 'ok',
    authKind: 'none',
    structured: bootstrapStructured(result.data, args['person'], suppress),
  };
}

export async function dispatchTool(
  deps: McpDeps,
  name: string,
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): Promise<ToolOutcome> {
  try {
    return await dispatchToolInner(deps, name, args, ctx);
  } catch {
    // Exceção interna vira erro genérico (o protocolo traduz para
    // -32603, sem stack nem detalhe de SQL/D1) — nunca vaza para o
    // catch de rota, que responderia fora do JSON-RPC.
    return { kind: 'internal' };
  }
}

async function dispatchToolInner(
  deps: McpDeps,
  name: string,
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): Promise<ToolOutcome> {
  const def = toolDef(name);
  if (!def) {
    // Tool desconhecida: erro genérico, sem ecoar o nome recebido, e
    // contando no limite de protocolo por IP (rejeição sem credencial).
    return protocolRejection(deps, ctx, {
      kind: 'protocol_error',
      code: -32602,
      message: 'tool desconhecida',
    });
  }
  if (name === 'central_criar') return centralCriar(deps, args, ctx);
  if (name === 'central_entrar') return centralEntrar(deps, args, ctx);

  const auth = await authenticate(deps, args, ctx);
  if (!auth.ok) return auth.outcome;
  const outcome = await dispatchAuthenticated(deps, name, args, auth);
  return { ...outcome, authKind: auth.authKind };
}

type Authenticated = Extract<AuthResult, { ok: true }>;

async function dispatchAuthenticated(
  deps: McpDeps,
  name: string,
  args: Record<string, unknown>,
  auth: Authenticated,
): Promise<ToolOutcome> {
  const { coupleId, person } = auth;
  const required = requiredScopeForTool(name);
  const isRead = required === 'leitura';
  const max = isRead ? MCP_READ_LIMIT_PER_HOUR : MCP_WRITE_LIMIT_PER_HOUR;
  // Limite por token MCP além do por central (REQ-HARD-17): os dois
  // precisam passar, para N tokens não multiplicarem a quota da
  // central. A chave leva o id público da linha, nunca valor/hash.
  // Rejeição por escopo/confirmação conta aqui, porque o limite é
  // cobrado antes do gate — tentativa negada não fica de graça.
  if (auth.authKind === 'mcp' && auth.tokenId !== null) {
    const tokenLimited = await checkLimit(
      deps,
      isRead ? `mcp-read|tok:${auth.tokenId}` : `mcp-write|tok:${auth.tokenId}`,
      max,
    );
    if (tokenLimited) return tokenLimited;
  }
  const limited = await checkLimit(
    deps,
    isRead ? `mcp-read|${coupleId}` : `mcp-write|${coupleId}`,
    max,
  );
  if (limited) return limited;
  // Argumento desconhecido com credencial válida conta nos limites
  // acima (não fica de graça); sem credencial, quem conta é o limite
  // de protocolo, no authenticate/bootstrap.
  const unknown = unknownArgError(name, args);
  if (unknown) return unknown;
  // Gate de escopo (REQ-HARD-13/14): credencial válida sem permissão
  // é erro de execução nomeando o escopo que falta — não é 401, para
  // o agente pedir token novo ao humano em vez de tentar de novo.
  // Token de membro (janela) tem os poderes atuais, inclusive código.
  if (auth.authKind === 'mcp') {
    const scopes = auth.scopes ?? new Set<McpScope>();
    if (required === 'member-only' || required === null) {
      return {
        kind: 'scope_denied',
        message:
          `a tool "${name}" é member-only (só token de membro, fora de qualquer escopo ` +
          'MCP — nem leitura, nem escrita): gerar código de convite é ato do humano no ' +
          'app (faixa Central). Nada foi feito.',
      };
    }
    if (!hasScope(scopes, required)) {
      return {
        kind: 'scope_denied',
        message:
          `escopo insuficiente: a tool "${name}" exige o escopo "${required}" e este token MCP não o tem ` +
          '(escrita implica leitura). Peça ao humano para emitir um token novo na faixa Central ' +
          'do app (seção Agentes (MCP)). Nada foi lido nem escrito.',
      };
    }
  }

  switch (name) {
    case 'central_codigo_novo': {
      // Confirmação server-side sempre (REQ-HARD-23): gerar código
      // invalida o convite anterior. Token MCP nem chega aqui (gate
      // de escopo member-only acima).
      const confirmation = parseConfirmationArgs(args);
      if (isConfirmationOutcome(confirmation)) return confirmation;
      if (!confirmation.confirmado) {
        return confirmationRequired({
          acao: 'gerar código de convite novo',
          efeito: 'o código anterior deixa de valer na hora; tokens existentes não mudam',
        });
      }
      // O limite de 10/hora por central mora no núcleo compartilhado
      // com o REST (regenerate-code): um contador só, os dois
      // transportes contam nele e nenhum vira desvio do outro.
      const result = await deps.regenerateCode(coupleId);
      if (result.kind === 'rate_limited') return { kind: 'rate_limited' };
      if (result.kind !== 'ok' || !result.data) return { kind: 'internal' };
      return { kind: 'ok', structured: { ...result.data, aviso: CODE_AVICE } };
    }
    case 'central_resumo': {
      const state = await deps.readState(coupleId);
      const counts: Record<string, number> = {};
      for (const key of COLLECTION_KEYS) counts[key] = state[key].length;
      const config = state.wedding[0];
      const date = (config?.['date'] as string | null | undefined) ?? null;
      return {
        kind: 'ok',
        structured: {
          person,
          counts,
          weddingDate: date,
          weddingDaysRemaining: date !== null ? daysRemaining(date, deps.today()) : null,
        },
      };
    }
    case 'casamento_resumo': {
      const state = await deps.readState(coupleId);
      return {
        kind: 'ok',
        structured: casamentoResumo(state.vendors, state.wedding[0], deps.today()),
      };
    }
    case 'colecao_listar': {
      const collection = parseCollection(args);
      if (isOutcome(collection)) return collection;
      const limite = args['limite'] === undefined ? 50 : args['limite'];
      const deslocamento = args['deslocamento'] === undefined ? 0 : args['deslocamento'];
      if (
        typeof limite !== 'number' ||
        !Number.isInteger(limite) ||
        limite < 1 ||
        limite > 100
      ) {
        return toolError('campo "limite" inválido: esperado inteiro de 1 a 100.');
      }
      if (
        typeof deslocamento !== 'number' ||
        !Number.isInteger(deslocamento) ||
        deslocamento < 0
      ) {
        return toolError('campo "deslocamento" inválido: esperado inteiro maior ou igual a 0.');
      }
      const state = await deps.readState(coupleId);
      const all = state[collection];
      return {
        kind: 'ok',
        structured: {
          collection,
          total: all.length,
          limite,
          deslocamento,
          items: all.slice(deslocamento, deslocamento + limite).map(publicItem),
        },
      };
    }
    case 'item_adicionar': {
      const collection = parseCollection(args);
      if (isOutcome(collection)) return collection;
      const confirmation = parseConfirmationArgs(args);
      if (isConfirmationOutcome(confirmation)) return confirmation;
      const vote = parseVoteNote(collection, args);
      if (isVoteOutcome(vote)) return vote;
      if (!isRecord(args['campos'])) {
        return toolError(
          'campo "campos" inválido: esperado um objeto com os campos do item. Nada foi escrito.',
        );
      }
      const state = await deps.readState(coupleId);
      let existing: SyncItem | undefined;
      let id: string;
      if (collection === 'wedding') {
        id = 'casamento-data';
        existing = state.wedding.find((i) => i.id === id);
      } else if (collection === 'incomes') {
        const month = args['campos']['month'];
        if (typeof month !== 'string') {
          return toolError('campo "month" é obrigatório na coleção "incomes". Nada foi escrito.');
        }
        id = `renda-${month}`;
        existing = state.incomes.find((i) => i.id === id);
      } else {
        id = deps.newId();
      }
      if (!existing && state[collection].length >= (collectionDef(collection)?.limit ?? 0)) {
        return toolError(
          `coleção "${collection}" está no teto de ${collectionDef(collection)?.limit} itens. ` +
            'Remova um item antes de adicionar; nada foi escrito.',
        );
      }
      const built = buildItem(deps, collection, existing, id, args['campos'], vote, person, 'create');
      if (built.error || !built.item) return toolError(built.error ?? 'item inválido.');
      // Gate no upsert (lote corretivo do Judge, ressalva ao
      // REQ-HARD-24): adicionar sobre registro EXISTENTE (wedding/
      // incomes) é edição disfarçada — se o patch toca campo
      // financeiro ou limpa campo, vale o mesmo comportamento do
      // item_editar: sem confirmado, preview e nada escrito;
      // simular devolve o preview como sucesso. Criação nova segue
      // sem confirmação (reversível removendo). Voto/nota da própria
      // pessoa não disparam o gate (exceção registrada: minhaNota
      // null limpa só a própria nota).
      if (existing || confirmation.simular) {
        const alteracoes: Record<string, { atual: unknown; novo: unknown }> = {};
        for (const key of Object.keys(args['campos'])) {
          alteracoes[key] = {
            atual: existing?.[key] ?? null,
            novo: built.item[key] ?? null,
          };
        }
        const preview: Record<string, unknown> = {
          acao: existing ? 'editar item via upsert (item_adicionar)' : 'adicionar item',
          collection,
          id,
          titulo: existing ? itemLabel(existing) : itemLabel(built.item),
          alteracoes,
        };
        // Simulação vence, mesmo com confirmado presente (REQ-HARD-24).
        if (confirmation.simular) {
          const current = existing ?? built.item;
          return {
            kind: 'ok',
            structured: {
              collection,
              created: false,
              item: publicItem(current),
              atualizadoEm: stamp(current),
              simulacao: true,
              preview,
            },
          };
        }
        if (
          existing &&
          editRequiresConfirmation(collection, args['campos']) &&
          !confirmation.confirmado
        ) {
          return confirmationRequired(preview);
        }
      }
      if (built.changed) {
        await writeItem(deps, coupleId, state, collection, built.item);
      }
      return {
        kind: 'ok',
        structured: {
          collection,
          created: !existing,
          item: publicItem(built.item),
          atualizadoEm: stamp(built.item),
        },
      };
    }
    case 'item_editar': {
      const collection = parseCollection(args);
      if (isOutcome(collection)) return collection;
      const confirmation = parseConfirmationArgs(args);
      if (isConfirmationOutcome(confirmation)) return confirmation;
      const vote = parseVoteNote(collection, args);
      if (isVoteOutcome(vote)) return vote;
      const campos = args['campos'] === undefined ? {} : args['campos'];
      if (!isRecord(campos)) {
        return toolError(
          'campo "campos" inválido: esperado um objeto com os campos a mudar. Nada foi escrito.',
        );
      }
      if (
        Object.keys(campos).length === 0 &&
        vote.marcadoPorMim === undefined &&
        vote.minhaNota === undefined
      ) {
        return toolError(
          'nada para editar: envie "campos", "marcadoPorMim" ou "minhaNota". Nada foi escrito.',
        );
      }
      let id: string;
      if (collection === 'wedding' && args['id'] === undefined) {
        id = 'casamento-data';
      } else if (typeof args['id'] === 'string' && args['id'] !== '' && args['id'].length <= 128) {
        id = args['id'];
      } else {
        return toolError('campo "id" inválido: esperado o id do item. Nada foi escrito.');
      }
      const state = await deps.readState(coupleId);
      const existing = state[collection].find((i) => i.id === id);
      if (!existing && collection !== 'wedding') {
        return toolError(
          `item não encontrado na coleção "${collection}" desta central. Nada foi escrito.`,
        );
      }
      if (
        collection === 'incomes' &&
        campos['month'] !== undefined &&
        campos['month'] !== existing?.['month']
      ) {
        return toolError(
          'campo "month" não muda na edição da renda (é a identidade do registro). Nada foi escrito.',
        );
      }
      if (existing) {
        const conflict = conflictOutcome(collection, existing, confirmation.esperadoAtualizadoEm);
        if (conflict) return conflict;
      }
      const built = buildItem(deps, collection, existing, id, campos, vote, person, 'edit');
      if (built.error || !built.item) return toolError(built.error ?? 'item inválido.');
      // Preview campo a campo (atual → novo) a partir do estado lido
      // e do item construído — sem query nova (DESIGN D7).
      const alteracoes: Record<string, { atual: unknown; novo: unknown }> = {};
      for (const key of Object.keys(campos)) {
        alteracoes[key] = {
          atual: existing?.[key] ?? null,
          novo: built.item[key] ?? null,
        };
      }
      if (vote.marcadoPorMim !== undefined) {
        alteracoes['marcadoPorMim'] = {
          atual: existing?.wantedBy?.includes(person) ?? false,
          novo: vote.marcadoPorMim,
        };
      }
      if (vote.minhaNota !== undefined) {
        const field = person === 'leonardo' ? 'ratingLeonardo' : 'ratingJulia';
        alteracoes['minhaNota'] = { atual: existing?.[field] ?? null, novo: vote.minhaNota };
      }
      const preview: Record<string, unknown> = {
        acao: 'editar item',
        collection,
        id,
        titulo: existing ? itemLabel(existing) : id,
        alteracoes,
      };
      // Simulação vence, mesmo com confirmado presente (REQ-HARD-24).
      if (confirmation.simular) {
        const current = existing ?? built.item;
        return {
          kind: 'ok',
          structured: {
            collection,
            changed: false,
            item: publicItem(current),
            atualizadoEm: stamp(current),
            simulacao: true,
            preview,
          },
        };
      }
      if (
        editRequiresConfirmation(collection, campos) &&
        !confirmation.confirmado
      ) {
        return confirmationRequired(preview);
      }
      if (built.changed) {
        await writeItem(deps, coupleId, state, collection, built.item);
      }
      return {
        kind: 'ok',
        structured: {
          collection,
          changed: built.changed === true,
          item: publicItem(built.item),
          atualizadoEm: stamp(built.item),
        },
      };
    }
    case 'item_remover': {
      const collection = parseCollection(args);
      if (isOutcome(collection)) return collection;
      const confirmation = parseConfirmationArgs(args);
      if (isConfirmationOutcome(confirmation)) return confirmation;
      if (collection === 'wedding') {
        return toolError(
          'a configuração do casamento não é removível. Para limpar a data, use item_editar ' +
            'na coleção "wedding" com campos { "date": null }.',
        );
      }
      const id = args['id'];
      if (typeof id !== 'string' || id === '' || id.length > 128) {
        return toolError('campo "id" inválido: esperado o id do item. Nada foi escrito.');
      }
      const state = await deps.readState(coupleId);
      const existing = state[collection].find((i) => i.id === id);
      if (!existing) {
        return toolError(
          `item não encontrado na coleção "${collection}" desta central. Nada foi escrito.`,
        );
      }
      const conflict = conflictOutcome(collection, existing, confirmation.esperadoAtualizadoEm);
      if (conflict) return conflict;
      const preview: Record<string, unknown> = {
        acao: 'remover item',
        collection,
        id,
        titulo: itemLabel(existing),
        item: publicItem(existing),
      };
      if (confirmation.simular) {
        return {
          kind: 'ok',
          structured: { collection, id, removed: false, simulacao: true, preview },
        };
      }
      if (!confirmation.confirmado) return confirmationRequired(preview);
      await removeItem(deps, coupleId, state, collection, existing, deps.now());
      return { kind: 'ok', structured: { collection, id, removed: true } };
    }
    default:
      return {
        kind: 'protocol_error',
        code: -32602,
        message: 'tool desconhecida',
      };
  }
}
