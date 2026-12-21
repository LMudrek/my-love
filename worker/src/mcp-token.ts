/**
 * Token MCP escopado (fase de endurecimento, REQ-HARD-01..18): módulo
 * puro com formato da credencial, escopos, matriz tool × escopo, lista
 * fechada de campos financeiros e decisão de confirmação exigida.
 * Sem D1 e sem estado: o Worker (index.ts) guarda só o SHA-256 e os
 * handlers (mcp-tools.ts) cobram a matriz a cada chamada.
 */

import type { CollectionKey } from './mcp-catalog.ts';

export type McpScope = 'leitura' | 'escrita';

export const MCP_SCOPES: readonly McpScope[] = ['leitura', 'escrita'];

/** Prefixo que distingue a credencial de agente sem tocar o D1. */
export const MCP_TOKEN_PREFIX = 'mcp_';

/** `mcp_` + 43 caracteres base64url de 32 bytes (256 bits). */
const MCP_TOKEN_RE = /^mcp_[A-Za-z0-9_-]{43}$/;

export const MCP_TOKEN_DEFAULT_VALIDITY_DAYS = 30;
export const MCP_TOKEN_MAX_VALIDITY_DAYS = 90;
export const MCP_TOKEN_MAX_ACTIVE_PER_PERSON = 10;
export const MCP_TOKEN_LABEL_MAX_LENGTH = 60;

/** Limites de gestão por central (REQ-HARD-09), janela de 1 hora. */
export const MCP_TOKEN_CREATE_LIMIT_PER_HOUR = 10;
export const MCP_TOKEN_REVOKE_LIMIT_PER_HOUR = 30;
export const MCP_TOKEN_LIST_LIMIT_PER_HOUR = 120;

/** Linha revogada/expirada há mais que isto é limpa oportunisticamente. */
export const MCP_TOKEN_CLEANUP_AFTER_MS = 30 * 24 * 3600 * 1000;

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Gera um token MCP novo: 32 bytes de `crypto.getRandomValues`
 * (entropia cheia, sem bits de versão de UUID). A fonte de bytes é
 * injetável só para o teste provar o formato de forma determinística.
 */
export function generateMcpToken(
  randomBytes: (length: number) => Uint8Array = (length) =>
    crypto.getRandomValues(new Uint8Array(length)),
): string {
  return MCP_TOKEN_PREFIX + base64Url(randomBytes(32));
}

/** Formato exato do token MCP (REQ-HARD-01). */
export function isMcpTokenFormat(value: unknown): value is string {
  return typeof value === 'string' && MCP_TOKEN_RE.test(value);
}

/** Começa com o prefixo — roteia a auth e barra o funil REST. */
export function looksLikeMcpToken(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(MCP_TOKEN_PREFIX);
}

/**
 * Escopos gravados na linha (`leitura,escrita`) → conjunto efetivo.
 * Fail-closed (REQ-HARD-10): lista vazia ou qualquer valor desconhecido
 * (linha adulterada) = nenhum escopo — autentica, mas nenhuma tool de
 * dados passa.
 */
export function parseStoredScopes(stored: string | null | undefined): Set<McpScope> {
  const scopes = new Set<McpScope>();
  if (!stored) return scopes;
  for (const part of stored.split(',')) {
    if (part === 'leitura' || part === 'escrita') scopes.add(part);
    else return new Set<McpScope>();
  }
  return scopes;
}

export interface McpTokenInput {
  label: string;
  scopes: McpScope[];
  validityDays: number;
}

export type McpTokenInputResult =
  | { ok: true; value: McpTokenInput }
  | { ok: false; field: 'label' | 'scopes' | 'validityDays'; message: string };

/**
 * Valida o corpo da emissão (REQ-HARD-03). `person`/`coupleId` no corpo
 * nunca são lidos aqui — pessoa e central vêm do token de membro
 * chamador (REQ-HARD-02), então campo forjado é simplesmente ignorado.
 */
export function validateMcpTokenInput(body: unknown): McpTokenInputResult {
  const record =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const label = typeof record['label'] === 'string' ? record['label'].trim() : '';
  if (label.length < 1 || label.length > MCP_TOKEN_LABEL_MAX_LENGTH) {
    return {
      ok: false,
      field: 'label',
      message: `campo "label" inválido: esperado texto de 1 a ${MCP_TOKEN_LABEL_MAX_LENGTH} caracteres (nome do agente ou cliente). Nada foi criado.`,
    };
  }
  const rawScopes = record['scopes'];
  if (
    !Array.isArray(rawScopes) ||
    rawScopes.length === 0 ||
    rawScopes.some((s) => s !== 'leitura' && s !== 'escrita') ||
    new Set(rawScopes).size !== rawScopes.length
  ) {
    return {
      ok: false,
      field: 'scopes',
      message:
        'campo "scopes" inválido: esperado lista não vazia, sem repetição, só com "leitura" e/ou "escrita". Nada foi criado.',
    };
  }
  const scopes = MCP_SCOPES.filter((s) => rawScopes.includes(s));
  const rawValidity = record['validityDays'];
  const validityDays =
    rawValidity === undefined ? MCP_TOKEN_DEFAULT_VALIDITY_DAYS : rawValidity;
  if (
    typeof validityDays !== 'number' ||
    !Number.isInteger(validityDays) ||
    validityDays < 1 ||
    validityDays > MCP_TOKEN_MAX_VALIDITY_DAYS
  ) {
    return {
      ok: false,
      field: 'validityDays',
      message: `campo "validityDays" inválido: esperado inteiro de 1 a ${MCP_TOKEN_MAX_VALIDITY_DAYS} (padrão ${MCP_TOKEN_DEFAULT_VALIDITY_DAYS}). Nada foi criado.`,
    };
  }
  return { ok: true, value: { label, scopes, validityDays } };
}

/**
 * Matriz tool × escopo (REQ-HARD-13/14): `null` = bootstrap sem
 * credencial; `'member-only'` = fora de qualquer escopo MCP
 * (`central_codigo_novo` fecha a cadeia código → entrar como outra
 * pessoa para agente, mesmo com escrita).
 */
export type ToolScopeRequirement = McpScope | 'member-only' | null;

export function requiredScopeForTool(toolName: string): ToolScopeRequirement {
  switch (toolName) {
    case 'central_criar':
    case 'central_entrar':
      return null;
    case 'central_codigo_novo':
      return 'member-only';
    case 'central_resumo':
    case 'colecao_listar':
    case 'casamento_resumo':
      return 'leitura';
    case 'item_adicionar':
    case 'item_editar':
    case 'item_remover':
      return 'escrita';
    default:
      return 'member-only';
  }
}

/** `escrita` implica `leitura` (REQ-HARD-12), cobrado no servidor. */
export function hasScope(scopes: ReadonlySet<McpScope>, required: McpScope): boolean {
  if (required === 'leitura') return scopes.has('leitura') || scopes.has('escrita');
  return scopes.has('escrita');
}

/**
 * Campos financeiros por coleção (lista fechada do REQ-HARD-23):
 * editar um deles exige `confirmado: true`. Casamento fica dentro de
 * leitura/escrita, sem escopo próprio (DESIGN D2).
 */
export const FINANCIAL_FIELDS: Record<CollectionKey, readonly string[]> = {
  titles: [],
  roles: ['costBRL'],
  agenda: [],
  wedding: ['estimatedTotalBRL'],
  vendors: [
    'totalBRL',
    'paidBRL',
    'paidByLeonardoBRL',
    'paidByJuliaBRL',
    'estimatedBRL',
  ],
  trips: ['budgetBRL'],
  incomes: ['incomeJuliaBRL', 'incomeLeonardoBRL', 'savedTogetherBRL'],
  expenses: ['amountBRL'],
  wishes: ['priceBRL'],
  market: [],
};

/**
 * A edição exige confirmação? (REQ-HARD-23): patch toca campo
 * financeiro da coleção ou limpa campo de `campos` (`null`/`''`).
 * Voto/nota da própria pessoa não exigem: desmarcar e limpar a
 * própria nota são rotina reversível, e fricção ali só treinaria
 * confirmar sem ler.
 */
export function editRequiresConfirmation(
  collection: CollectionKey,
  campos: Record<string, unknown>,
): boolean {
  const financial = FINANCIAL_FIELDS[collection];
  for (const [key, value] of Object.entries(campos)) {
    if (financial.includes(key)) return true;
    if (value === null || value === '') return true;
  }
  return false;
}
