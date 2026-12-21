import {
  createMarketItem,
  editMarketItem,
  marketInCart,
  MarketItem,
  NewMarket,
  nextMarketStatus,
} from '../../domain/modules/market';
import { removeFromState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso de Mercado (F4): CRUD, avanço para-comprar→no-carrinho
 * e "Concluir compra" apagando os do carrinho COM tombstones (nunca
 * delete puro — sem tombstone o item ressuscitaria no merge). */

export function addMarketItem(deps: CatalogDeps, data: NewMarket): MarketItem {
  const item = createMarketItem(deps.ids.newId(), data, deps.clock.now());
  const s = deps.state.get();
  deps.state.set({ ...s, market: [item, ...s.market] });
  return item;
}

export function editMarket(deps: CatalogDeps, id: string, data: NewMarket): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    market: s.market.map((item) =>
      item.id === id ? editMarketItem(item, data, deps.clock.now()) : item,
    ),
  });
}

export function advanceMarketStatus(deps: CatalogDeps, id: string): void {
  const current = deps.state.get().market.find((item) => item.id === id);
  if (!current) return;
  editMarket(deps, id, { ...current, status: nextMarketStatus(current.status) });
}

export function removeMarketItem(deps: CatalogDeps, id: string): void {
  deps.state.set(removeFromState(deps.state.get(), 'market', id, deps.clock.now()));
}

/** Concluir compra: tombstone por item no carrinho; devolve quantos saíram. */
export function completePurchase(deps: CatalogDeps): number {
  const inCart = marketInCart(deps.state.get().market);
  const now = deps.clock.now();
  let state = deps.state.get();
  for (const item of inCart) {
    state = removeFromState(state, 'market', item.id, now);
  }
  if (inCart.length > 0) deps.state.set(state);
  return inCart.length;
}
