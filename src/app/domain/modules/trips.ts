import {
  editModuleItem,
  isValidDate,
  isValidMoney,
  ModuleItem,
  stampAllFields,
} from './field';

/** Viagens (paridade): destino, país, data e orçamento, com estados
 * desejada → planejada → feita. A UI é da F4; o modelo de sync nasce
 * na F3 para o contrato V2 já cobrir todas as coleções. */

export type TripStatus = 'desejada' | 'planejada' | 'feita';
export const TRIP_STATUSES: readonly TripStatus[] = ['desejada', 'planejada', 'feita'];

export interface TripItem extends ModuleItem {
  destination: string;
  country: string;
  date: string | null;
  budgetBRL: number | null;
  status: TripStatus;
}

export const TRIP_FIELDS = ['destination', 'country', 'date', 'budgetBRL', 'status'] as const;

export interface NewTrip {
  destination: string;
  country?: string;
  date?: string | null;
  budgetBRL?: number | null;
  status: TripStatus;
}

function normalizeTrip(data: NewTrip): Omit<TripItem, keyof ModuleItem> {
  const destination = data.destination.trim();
  if (!destination) throw new Error('Viagem precisa de destino.');
  const date = data.date ? data.date : null;
  if (date !== null && !isValidDate(date)) throw new Error('Data da viagem inválida.');
  const budgetBRL = data.budgetBRL ?? null;
  if (!isValidMoney(budgetBRL)) throw new Error('Orçamento não pode ser negativo.');
  return { destination, country: (data.country ?? '').trim(), date, budgetBRL, status: data.status };
}

export function createTripItem(id: string, data: NewTrip, now: number): TripItem {
  return stampAllFields(
    { id, ...normalizeTrip(data), createdAt: now, updatedAt: now },
    TRIP_FIELDS,
    now,
  );
}

export function editTripItem(item: TripItem, data: NewTrip, now: number): TripItem {
  return editModuleItem(item, normalizeTrip(data), TRIP_FIELDS, now);
}

/** Países distintos das viagens feitas (sem caixa/espaços) — Início. */
export function visitedCountries(trips: TripItem[]): string[] {
  const seen = new Map<string, string>();
  for (const trip of trips) {
    if (trip.status !== 'feita') continue;
    const country = trip.country.trim();
    if (!country) continue;
    const key = country.toLocaleLowerCase('pt-BR');
    if (!seen.has(key)) seen.set(key, country);
  }
  return [...seen.values()];
}

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  desejada: 'Desejada',
  planejada: 'Planejada',
  feita: 'Feita',
};

/** Avanço cíclico do estado (como no artefato): feita volta p/ desejada. */
export function nextTripStatus(status: TripStatus): TripStatus {
  const i = TRIP_STATUSES.indexOf(status);
  return TRIP_STATUSES[(i + 1) % TRIP_STATUSES.length];
}

/** Lista ordenada por estado, depois data (sem data por último) e destino. */
export function sortTrips(trips: TripItem[]): TripItem[] {
  return [...trips].sort(
    (a, b) =>
      TRIP_STATUSES.indexOf(a.status) - TRIP_STATUSES.indexOf(b.status) ||
      (a.date ?? '9999-12-31').localeCompare(b.date ?? '9999-12-31') ||
      a.destination.localeCompare(b.destination, 'pt-BR'),
  );
}
