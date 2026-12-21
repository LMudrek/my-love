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
