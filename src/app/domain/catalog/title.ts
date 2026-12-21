import { PersonId, toggleWanted, toggleWantedAt } from './person';

/**
 * Agregado Título (T6): o item continua sendo dado serializável (o sync e
 * o export dependem da forma JSON), mas toda mudança de estado passa por
 * uma função do agregado que protege os invariantes — nada de atribuição
 * direta de campo fora do domínio. Funções puras: devolvem item novo.
 */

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

export interface TitleSearchResult {
  externalId: string;
  title: string;
  kind: TitleKind;
  year?: number;
  posterUrl?: string;
  synopsis?: string;
  source: TitleSource;
}

/** Marca "quero ver" para a pessoa. Idempotente: já marcado, o carimbo
 * original fica (não é uma decisão nova). */
export function markTitleWanted(item: TitleItem, person: PersonId, now: number): TitleItem {
  if (item.wantedBy.includes(person)) return item;
  return {
    ...item,
    wantedBy: [...item.wantedBy, person],
    wantedAt: toggleWantedAt(item.wantedAt, person, now),
  };
}

/** Desmarca "quero ver". Idempotente como o mark. */
export function unmarkTitleWanted(item: TitleItem, person: PersonId, now: number): TitleItem {
  if (!item.wantedBy.includes(person)) return item;
  return {
    ...item,
    wantedBy: item.wantedBy.filter((p) => p !== person),
    wantedAt: toggleWantedAt(item.wantedAt, person, now),
  };
}

/** Alterna a marcação (o gesto da UI), carimbando a decisão (B6). */
export function toggleTitleWanted(item: TitleItem, person: PersonId, now: number): TitleItem {
  return {
    ...item,
    wantedBy: toggleWanted(item.wantedBy, person),
    wantedAt: toggleWantedAt(item.wantedAt, person, now),
  };
}

export function setTitleStatus(item: TitleItem, status: TitleStatus): TitleItem {
  return { ...item, status };
}

/**
 * Nota 1–5 de uma pessoa. Invariantes (T6): só com status `assistido` e
 * só inteiro de 1 a 5 — fora disso, rejeita com erro em vez de gravar
 * dado que a UI nunca mostraria. Quem chama a partir da UI (estrelas
 * 1–5, visíveis só em `assistido`) nunca cai na rejeição.
 */
export function rateTitle(item: TitleItem, person: PersonId, stars: number): TitleItem {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new RangeError(`Nota fora de 1–5: ${stars}`);
  }
  if (item.status !== 'assistido') {
    throw new Error('Nota só depois de assistir (status assistido).');
  }
  return person === 'leonardo'
    ? { ...item, ratingLeonardo: stars }
    : { ...item, ratingJulia: stars };
}

export function setTitleWhereToWatch(item: TitleItem, whereToWatch: string): TitleItem {
  // '' é um valor (o campo foi limpo) e precisa serializar e propagar
  // no merge: `undefined` some no JSON e os dois merges (front e
  // Worker) pulam `undefined` do lado mais novo, então o valor antigo
  // sobrevivia (F1). A string vazia é definida e vence no merge.
  return { ...item, whereToWatch: whereToWatch.trim() };
}
