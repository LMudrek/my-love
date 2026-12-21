import { PersonId, toggleWanted, toggleWantedAt } from './person';

/**
 * Agregado Rolê (T6): mesmo desenho do Título — dado serializável,
 * mudança de estado só pelas funções do agregado. Funções puras.
 */

export type RoleType = 'jantar' | 'cinema' | 'em casa' | 'ao ar livre' | 'viagem curta';
export const ROLE_TYPES: RoleType[] = ['jantar', 'cinema', 'em casa', 'ao ar livre', 'viagem curta'];

export type RoleStatus = 'ideia' | 'fazendo' | 'feito';

export interface RoleItem {
  id: string;
  title: string;
  type: RoleType;
  place?: string;
  costBRL?: number;
  date?: string; // YYYY-MM-DD
  wantedBy: PersonId[];
  /** Última marcação/desmarcação por pessoa (ms desde epoch) — ver TitleItem. */
  wantedAt?: Partial<Record<PersonId, number>>;
  status: RoleStatus;
  createdAt: number;
  /** Última edição — usado pelo merge de sincronização (last-write-wins). */
  updatedAt?: number;
}

/** Marca "quero ir" para a pessoa. Idempotente no carimbo. */
export function markRoleWanted(item: RoleItem, person: PersonId, now: number): RoleItem {
  if (item.wantedBy.includes(person)) return item;
  return {
    ...item,
    wantedBy: [...item.wantedBy, person],
    wantedAt: toggleWantedAt(item.wantedAt, person, now),
  };
}

/** Desmarca "quero ir". Idempotente como o mark. */
export function unmarkRoleWanted(item: RoleItem, person: PersonId, now: number): RoleItem {
  if (!item.wantedBy.includes(person)) return item;
  return {
    ...item,
    wantedBy: item.wantedBy.filter((p) => p !== person),
    wantedAt: toggleWantedAt(item.wantedAt, person, now),
  };
}

/** Alterna a marcação (o gesto da UI), carimbando a decisão (B6). */
export function toggleRoleWanted(item: RoleItem, person: PersonId, now: number): RoleItem {
  return {
    ...item,
    wantedBy: toggleWanted(item.wantedBy, person),
    wantedAt: toggleWantedAt(item.wantedAt, person, now),
  };
}

export function setRoleStatus(item: RoleItem, status: RoleStatus): RoleItem {
  return { ...item, status };
}
