/**
 * As duas pessoas da central (T5). Domínio puro.
 * Cores aprovadas: Leonardo azul-marinho, Júlia dourado.
 */

export type PersonId = 'leonardo' | 'julia';

export const PEOPLE: Record<PersonId, { name: string; short: string; color: string }> = {
  leonardo: { name: 'Leonardo', short: 'Leo', color: '#1B3A5C' },
  julia: { name: 'Júlia', short: 'Júlia', color: '#7C6118' },
};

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
