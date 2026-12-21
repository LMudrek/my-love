import { editModuleItem, ModuleItem, stampAllFields } from './field';

/** Mercado (paridade, UI na F5): o que falta comprar, quantidade em
 * texto livre e observação; estados para-comprar → no-carrinho.
 * "Concluir compra" apaga os do carrinho com tombstones (caso de uso). */

export type MarketStatus = 'para-comprar' | 'no-carrinho';
export const MARKET_STATUSES: readonly MarketStatus[] = ['para-comprar', 'no-carrinho'];

export interface MarketItem extends ModuleItem {
  title: string;
  quantity: string;
  note: string;
  status: MarketStatus;
}

export const MARKET_FIELDS = ['title', 'quantity', 'note', 'status'] as const;

export interface NewMarket {
  title: string;
  quantity?: string;
  note?: string;
  status: MarketStatus;
}

function normalizeMarket(data: NewMarket): Omit<MarketItem, keyof ModuleItem> {
  const title = data.title.trim();
  if (!title) throw new Error('Item de mercado precisa de nome.');
  return {
    title,
    quantity: (data.quantity ?? '').trim(),
    note: (data.note ?? '').trim(),
    status: data.status,
  };
}

export function createMarketItem(id: string, data: NewMarket, now: number): MarketItem {
  return stampAllFields(
    { id, ...normalizeMarket(data), createdAt: now, updatedAt: now },
    MARKET_FIELDS,
    now,
  );
}

export function editMarketItem(item: MarketItem, data: NewMarket, now: number): MarketItem {
  return editModuleItem(item, normalizeMarket(data), MARKET_FIELDS, now);
}
