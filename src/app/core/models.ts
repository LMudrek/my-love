export type PersonId = 'leonardo' | 'julia';

export const PEOPLE: Record<PersonId, { name: string; short: string; color: string }> = {
  leonardo: { name: 'Leonardo', short: 'Leo', color: '#1B3A5C' },
  julia: { name: 'Júlia', short: 'Júlia', color: '#A9852F' },
};

export type TitleKind = 'filme' | 'serie';
export type TitleStatus = 'quero' | 'assistindo' | 'assistido';
export type TitleSource = 'tvmaze' | 'tmdb' | 'manual';

export interface TitleItem {
  id: string;
  title: string;
  kind: TitleKind;
  year?: number;
  posterUrl?: string;
  synopsis?: string;
  whereToWatch?: string;
  source: TitleSource;
  externalId?: string;
  wantedBy: PersonId[];
  /** Última marcação/desmarcação por pessoa (ms desde epoch). Permite o
   * merge por campo de wantedBy: cada pessoa decide pelo seu carimbo mais
   * recente, em vez de o item inteiro ser last-write-wins (B6). */
  wantedAt?: Partial<Record<PersonId, number>>;
  status: TitleStatus;
  ratingLeonardo?: number; // 1..5
  ratingJulia?: number; // 1..5
  createdAt: number;
  /** Última edição — usado pelo merge de sincronização (last-write-wins). */
  updatedAt?: number;
}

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

export interface TitleSearchResult {
  externalId: string;
  title: string;
  kind: TitleKind;
  year?: number;
  posterUrl?: string;
  synopsis?: string;
  source: TitleSource;
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function toggleWanted(wantedBy: PersonId[], person: PersonId): PersonId[] {
  return wantedBy.includes(person)
    ? wantedBy.filter((p) => p !== person)
    : [...wantedBy, person];
}

/** Carimba a última marcação/desmarcação de uma pessoa (B6). */
export function toggleWantedAt(
  wantedAt: Partial<Record<PersonId, number>> | undefined,
  person: PersonId,
  now: number,
): Partial<Record<PersonId, number>> {
  return { ...wantedAt, [person]: now };
}

export function isTogether(wantedBy: PersonId[]): boolean {
  return wantedBy.includes('leonardo') && wantedBy.includes('julia');
}
