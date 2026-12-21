import { PersonId } from '../../domain/catalog/person';
import {
  CouplePort,
  CreateMcpTokenInput,
  CreatedCouple,
  CreatedMcpToken,
  JoinedCouple,
  McpTokenInfo,
} from '../../domain/ports/couple.port';
import { WorkerHttpClient } from './worker-http-client';

/** Adaptador HTTP da porta CouplePort (T12). */
export class WorkerCoupleAdapter implements CouplePort {
  constructor(private readonly http: WorkerHttpClient) {}

  create(person: PersonId): Promise<CreatedCouple> {
    return this.http.callJson<CreatedCouple>('/api/couple', 'POST', { person });
  }

  join(code: string, person: PersonId): Promise<JoinedCouple> {
    return this.http.callJson<JoinedCouple>('/api/couple/join', 'POST', { code, person });
  }

  regenerateCode(): Promise<{ code: string }> {
    return this.http.callJson<{ code: string }>('/api/couple/regenerate-code', 'POST');
  }

  async listMcpTokens(): Promise<McpTokenInfo[]> {
    const data = await this.http.callJson<{ tokens: McpTokenInfo[] }>(
      '/api/mcp-tokens',
      'GET',
    );
    return data.tokens;
  }

  createMcpToken(input: CreateMcpTokenInput): Promise<CreatedMcpToken> {
    return this.http.callJson<CreatedMcpToken>('/api/mcp-tokens', 'POST', input);
  }

  async revokeMcpToken(id: string): Promise<void> {
    await this.http.callJson<undefined>(
      `/api/mcp-tokens/${encodeURIComponent(id)}`,
      'DELETE',
    );
  }
}
