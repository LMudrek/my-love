import {
  createTripItem,
  editTripItem,
  NewTrip,
  nextTripStatus,
  TripItem,
} from '../../domain/modules/trips';
import { removeFromState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso de Viagens (F4): CRUD + avanço desejada→planejada→feita. */

export function addTrip(deps: CatalogDeps, data: NewTrip): TripItem {
  const item = createTripItem(deps.ids.newId(), data, deps.clock.now());
  const s = deps.state.get();
  deps.state.set({ ...s, trips: [item, ...s.trips] });
  return item;
}

export function editTrip(deps: CatalogDeps, id: string, data: NewTrip): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    trips: s.trips.map((item) =>
      item.id === id ? editTripItem(item, data, deps.clock.now()) : item,
    ),
  });
}

export function advanceTripStatus(deps: CatalogDeps, id: string): void {
  const current = deps.state.get().trips.find((item) => item.id === id);
  if (!current) return;
  editTrip(deps, id, { ...current, status: nextTripStatus(current.status) });
}

export function removeTrip(deps: CatalogDeps, id: string): void {
  deps.state.set(removeFromState(deps.state.get(), 'trips', id, deps.clock.now()));
}
