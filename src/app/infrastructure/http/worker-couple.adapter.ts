import { PersonId } from '../../domain/catalog/person';
import { CouplePort, CreatedCouple, JoinedCouple } from '../../domain/ports/couple.port';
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
}
