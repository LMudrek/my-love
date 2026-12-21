import { PersonId } from '../../domain/catalog/person';
import {
  rateTitle,
  setTitleStatus as applyTitleStatus,
  setTitleWhereToWatch as applyWhereToWatch,
  TitleItem,
  TitleStatus,
  toggleTitleWanted as applyToggleWanted,
} from '../../domain/catalog/title';
import { CatalogDeps } from './catalog-state';

/** Casos de uso de títulos (T15): uma intenção do usuário, testável sem
 * Angular, delegando os invariantes ao agregado (domain/catalog/title). */

export type NewTitle = Omit<TitleItem, 'id' | 'wantedBy' | 'status' | 'createdAt'>;

export function addTitle(deps: CatalogDeps, data: NewTitle): TitleItem {
  const item: TitleItem = {
    ...data,
    id: deps.ids.newId(),
    wantedBy: [],
    status: 'quero',
    createdAt: deps.clock.now(),
  };
  const s = deps.state.get();
  deps.state.set({ ...s, titles: [item, ...s.titles] });
  return item;
}

function updateTitle(deps: CatalogDeps, id: string, fn: (t: TitleItem) => TitleItem): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    titles: s.titles.map((t) => (t.id === id ? { ...fn(t), updatedAt: deps.clock.now() } : t)),
  });
}

export function toggleTitleWanted(deps: CatalogDeps, id: string, person: PersonId): void {
  updateTitle(deps, id, (t) => applyToggleWanted(t, person, deps.clock.now()));
}

export function setTitleStatus(deps: CatalogDeps, id: string, status: TitleStatus): void {
  updateTitle(deps, id, (t) => applyTitleStatus(t, status));
}

export function setTitleRating(
  deps: CatalogDeps,
  id: string,
  person: PersonId,
  stars: number,
): void {
  // A UI só oferece estrelas 1–5 em status `assistido`; o clamp preserva
  // o comportamento anterior para qualquer outro chamador e o agregado
  // (rateTitle) protege o invariante.
  const rating = Math.min(5, Math.max(1, Math.round(stars)));
  const current = deps.state.get().titles.find((t) => t.id === id);
  if (!current || current.status !== 'assistido') return;
  updateTitle(deps, id, (t) => rateTitle(t, person, rating));
}

export function setTitleWhereToWatch(deps: CatalogDeps, id: string, where: string): void {
  updateTitle(deps, id, (t) => applyWhereToWatch(t, where));
}

export function removeTitle(deps: CatalogDeps, id: string): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    titles: s.titles.filter((t) => t.id !== id),
    deleted: [...s.deleted, { id, kind: 'title' as const, deletedAt: deps.clock.now() }],
  });
}
