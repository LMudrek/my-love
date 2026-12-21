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

/** Porta da central do casal: criar, entrar, regenerar código (T10/T12). */
export interface CouplePort {
  create(person: PersonId): Promise<CreatedCouple>;
  join(code: string, person: PersonId): Promise<JoinedCouple>;
  regenerateCode(): Promise<{ code: string }>;
}
