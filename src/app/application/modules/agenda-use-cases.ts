import {
  AgendaItem,
  createAgendaItem,
  editAgendaItem,
  NewAgenda,
} from '../../domain/modules/agenda';
import { removeFromState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso da Agenda (F3): criar, editar e apagar compromisso.
 * Invariantes no agregado; aqui só a intenção + tombstone ao apagar. */

export function addAgenda(deps: CatalogDeps, data: NewAgenda): AgendaItem {
  const item = createAgendaItem(deps.ids.newId(), data, deps.clock.now());
  const s = deps.state.get();
  deps.state.set({ ...s, agenda: [item, ...s.agenda] });
  return item;
}

export function editAgenda(deps: CatalogDeps, id: string, data: NewAgenda): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    agenda: s.agenda.map((item) =>
      item.id === id ? editAgendaItem(item, data, deps.clock.now()) : item,
    ),
  });
}

export function removeAgenda(deps: CatalogDeps, id: string): void {
  deps.state.set(removeFromState(deps.state.get(), 'agenda', id, deps.clock.now()));
}
