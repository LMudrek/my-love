import {
  createWishItem,
  editWishItem,
  NewWish,
  nextWishStatus,
  WishItem,
} from '../../domain/modules/wishes';
import { removeFromState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso de Desejos (F4): CRUD + avanço quero→adquirido. */

export function addWish(deps: CatalogDeps, data: NewWish): WishItem {
  const item = createWishItem(deps.ids.newId(), data, deps.clock.now());
  const s = deps.state.get();
  deps.state.set({ ...s, wishes: [item, ...s.wishes] });
  return item;
}

export function editWish(deps: CatalogDeps, id: string, data: NewWish): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    wishes: s.wishes.map((item) =>
      item.id === id ? editWishItem(item, data, deps.clock.now()) : item,
    ),
  });
}

export function advanceWishStatus(deps: CatalogDeps, id: string): void {
  const current = deps.state.get().wishes.find((item) => item.id === id);
  if (!current) return;
  editWish(deps, id, { ...current, status: nextWishStatus(current.status) });
}

export function removeWish(deps: CatalogDeps, id: string): void {
  deps.state.set(removeFromState(deps.state.get(), 'wishes', id, deps.clock.now()));
}
