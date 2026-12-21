import { editModuleItem, isValidDate, isValidTime, ModuleItem, stampAllFields } from './field';

/** Agregado Agenda (F3): compromisso com data, hora opcional e tipo.
 * Aniversário é recorrência anual derivada (casa por mês-dia na
 * exibição), sem duplicar item. Sem estados. */

export type AgendaType = 'compromisso' | 'aniversario' | 'viagem' | 'casamento';
export const AGENDA_TYPES: readonly AgendaType[] = [
  'compromisso',
  'aniversario',
  'viagem',
  'casamento',
];
export const AGENDA_TYPE_LABELS: Record<AgendaType, string> = {
  compromisso: 'Compromisso',
  aniversario: 'Aniversário',
  viagem: 'Viagem',
  casamento: 'Casamento',
};

export interface AgendaItem extends ModuleItem {
  title: string;
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM ou null (sem hora)
  type: AgendaType;
}

export const AGENDA_FIELDS = ['title', 'date', 'time', 'type'] as const;

export interface NewAgenda {
  title: string;
  date: string;
  time?: string | null;
  type: AgendaType;
}

export function createAgendaItem(id: string, data: NewAgenda, now: number): AgendaItem {
  const title = data.title.trim();
  if (!title) throw new Error('Compromisso precisa de título.');
  if (!isValidDate(data.date)) throw new Error('Compromisso precisa de uma data válida.');
  const time = data.time ? data.time : null;
  if (time !== null && !isValidTime(time)) throw new Error('Hora inválida (use HH:MM).');
  return stampAllFields(
    { id, title, date: data.date, time, type: data.type, createdAt: now, updatedAt: now },
    AGENDA_FIELDS,
    now,
  );
}

export function editAgendaItem(item: AgendaItem, data: NewAgenda, now: number): AgendaItem {
  const created = createAgendaItem(item.id, data, item.createdAt);
  return editModuleItem(
    item,
    { title: created.title, date: created.date, time: created.time, type: created.type },
    AGENDA_FIELDS,
    now,
  );
}

/** Evento derivado para calendário/listas: compromisso da agenda ou
 * viagem com data. Aniversário aparece na ocorrência do ano/mês. */
export interface AgendaEvent {
  id: string;
  title: string;
  date: string; // ocorrência YYYY-MM-DD
  time: string | null;
  type: AgendaType;
  source: 'agenda' | 'trip';
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function toDateString(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Hoje no fuso local do aparelho, como YYYY-MM-DD. */
export function todayString(now: Date = new Date()): string {
  return toDateString(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * Ocorrência de um aniversário num ano: mesmo mês-dia; 29/02 em ano
 * não-bissexto cai em 28/02 (decisão registrada — nunca some do ano).
 */
export function birthdayOccurrence(date: string, year: number): string {
  const [, month, day] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return toDateString(year, month, Math.min(day, lastDay));
}

/** Próxima ocorrência de um aniversário a partir de hoje (inclusive). */
export function nextBirthday(date: string, today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = birthdayOccurrence(date, year);
  return thisYear >= today ? thisYear : birthdayOccurrence(date, year + 1);
}

interface TripLike {
  id: string;
  destination: string;
  country: string;
  date: string | null;
}

function tripEvent(trip: TripLike): AgendaEvent | null {
  if (!trip.date) return null;
  return {
    id: `trip-${trip.id}`,
    title: trip.country ? `${trip.destination}, ${trip.country}` : trip.destination,
    date: trip.date,
    time: null,
    type: 'viagem',
    source: 'trip',
  };
}

function sortEvents(events: AgendaEvent[]): AgendaEvent[] {
  return events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time ?? '').localeCompare(b.time ?? '') ||
      a.title.localeCompare(b.title),
  );
}

/** Eventos de um mês (calendário): agenda + viagens com data;
 * aniversários casam por mês-dia. Ordenados por data/hora/título. */
export function eventsInMonth(
  agenda: AgendaItem[],
  trips: TripLike[],
  year: number,
  month: number,
): AgendaEvent[] {
  const prefix = `${year}-${pad(month)}-`;
  const events: AgendaEvent[] = [];
  for (const item of agenda) {
    if (item.type === 'aniversario') {
      const occurrence = birthdayOccurrence(item.date, year);
      if (occurrence.startsWith(prefix)) {
        events.push({
          id: item.id,
          title: item.title,
          date: occurrence,
          time: item.time,
          type: item.type,
          source: 'agenda',
        });
      }
    } else if (item.date.startsWith(prefix)) {
      events.push({
        id: item.id,
        title: item.title,
        date: item.date,
        time: item.time,
        type: item.type,
        source: 'agenda',
      });
    }
  }
  for (const trip of trips) {
    const event = tripEvent(trip);
    if (event && event.date.startsWith(prefix)) events.push(event);
  }
  return sortEvents(events);
}

/**
 * Próximos compromissos a partir de hoje: aniversário rola para a
 * próxima ocorrência anual; o resto só entra se ainda não passou.
 */
export function upcomingEvents(
  agenda: AgendaItem[],
  trips: TripLike[],
  today: string,
  limit?: number,
): AgendaEvent[] {
  const events: AgendaEvent[] = [];
  for (const item of agenda) {
    const date = item.type === 'aniversario' ? nextBirthday(item.date, today) : item.date;
    if (date >= today) {
      events.push({ id: item.id, title: item.title, date, time: item.time, type: item.type, source: 'agenda' });
    }
  }
  for (const trip of trips) {
    const event = tripEvent(trip);
    if (event && event.date >= today) events.push(event);
  }
  const sorted = sortEvents(events);
  return limit === undefined ? sorted : sorted.slice(0, limit);
}

/** Compromissos nas próximas 3 semanas (resumo do Início): [hoje, hoje+21). */
export function countNextThreeWeeks(
  agenda: AgendaItem[],
  trips: TripLike[],
  today: string,
): number {
  const [y, m, d] = today.split('-').map(Number);
  const limitDate = new Date(Date.UTC(y, m - 1, d + 21));
  const limit = toDateString(
    limitDate.getUTCFullYear(),
    limitDate.getUTCMonth() + 1,
    limitDate.getUTCDate(),
  );
  return upcomingEvents(agenda, trips, today).filter((event) => event.date < limit).length;
}

/** Grade do calendário mensal: semanas começando no domingo, com os
 * dias do mês anterior/seguinte para fechar as semanas. */
export interface CalendarDay {
  date: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  hasEvent: boolean;
}

export function calendarGrid(
  year: number,
  month: number,
  today: string,
  eventDates: ReadonlySet<string>,
): CalendarDay[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startOffset = first.getUTCDay(); // 0 = domingo
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const weeks: CalendarDay[][] = [];
  for (let cell = 0; cell < totalCells; cell++) {
    const date = new Date(Date.UTC(year, month - 1, 1 - startOffset + cell));
    const dateString = toDateString(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
    );
    const day: CalendarDay = {
      date: dateString,
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month - 1,
      isToday: dateString === today,
      hasEvent: eventDates.has(dateString),
    };
    const weekIndex = Math.floor(cell / 7);
    weeks[weekIndex] = [...(weeks[weekIndex] ?? []), day];
  }
  return weeks;
}

export const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

/** `2028-08-19` → `19/08/2028`. */
export function formatDateBR(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

/** `2028-08-19` → `19 de agosto de 2028`. */
export function formatDateLong(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${day} de ${MONTH_NAMES[month - 1]} de ${year}`;
}

/** Cabeçalho do calendário: `agosto de 2028`. */
export function formatMonthYear(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} de ${year}`;
}
