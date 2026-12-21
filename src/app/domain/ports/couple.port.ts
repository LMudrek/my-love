import { PersonId } from '../catalog/person';

export interface CreatedCouple {
  coupleId: string;
  code: string;
  memberToken: string;
}

export interface JoinedCouple {
  coupleId: string;
  memberToken: string;
}

/** Escopo do token MCP: escrita implica leitura (servidor cobra). */
export type McpTokenScope = 'leitura' | 'escrita';

/** Token MCP como a listagem devolve: nunca valor nem hash. */
export interface McpTokenInfo {
  id: string;
  label: string;
  scopes: McpTokenScope[];
  person: PersonId;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

/** Emissão: o valor aparece só nesta resposta, uma única vez. */
export interface CreatedMcpToken {
  id: string;
  token: string;
  label: string;
  scopes: McpTokenScope[];
  person: PersonId;
  createdAt: number;
  expiresAt: number;
}

export interface CreateMcpTokenInput {
  label: string;
  scopes: McpTokenScope[];
  validityDays: number;
}

/** Porta da central do casal: criar, entrar, regenerar código e
 * gerir tokens MCP de agente (emitir/listar/revogar só com sessão
 * de membro — agente nunca gere token). */
export interface CouplePort {
  create(person: PersonId): Promise<CreatedCouple>;
  join(code: string, person: PersonId): Promise<JoinedCouple>;
  regenerateCode(): Promise<{ code: string }>;
  listMcpTokens(): Promise<McpTokenInfo[]>;
  createMcpToken(input: CreateMcpTokenInput): Promise<CreatedMcpToken>;
  revokeMcpToken(id: string): Promise<void>;
}
