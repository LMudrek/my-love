import { Who } from './finance';
import {
  editModuleItem,
  isValidMoney,
  ModuleItem,
  stampAllFields,
} from './field';

/** Desejos (paridade, UI na F5): título, de quem, preço e link
 * http/https, estados quero → adquirido. Sem categoria. */

export type WishStatus = 'quero' | 'adquirido';
export const WISH_STATUSES: readonly WishStatus[] = ['quero', 'adquirido'];

export interface WishItem extends ModuleItem {
  title: string;
  who: Who;
  priceBRL: number | null;
  link: string; // '' ou http(s)://…
  status: WishStatus;
}

export const WISH_FIELDS = ['title', 'who', 'priceBRL', 'link', 'status'] as const;

export interface NewWish {
  title: string;
  who: Who;
  priceBRL?: number | null;
  link?: string;
  status: WishStatus;
}

/** Link só http/https (nunca javascript: e afins). */
export function isValidLink(value: string): boolean {
  if (value === '') return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeWish(data: NewWish): Omit<WishItem, keyof ModuleItem> {
  const title = data.title.trim();
  if (!title) throw new Error('Desejo precisa de título.');
  const priceBRL = data.priceBRL ?? null;
  if (!isValidMoney(priceBRL)) throw new Error('Preço não pode ser negativo.');
  const link = (data.link ?? '').trim();
  if (!isValidLink(link)) throw new Error('Link precisa começar com http:// ou https://.');
  return { title, who: data.who, priceBRL, link, status: data.status };
}

export function createWishItem(id: string, data: NewWish, now: number): WishItem {
  return stampAllFields(
    { id, ...normalizeWish(data), createdAt: now, updatedAt: now },
    WISH_FIELDS,
    now,
  );
}

export function editWishItem(item: WishItem, data: NewWish, now: number): WishItem {
  return editModuleItem(item, normalizeWish(data), WISH_FIELDS, now);
}

export const WISH_STATUS_LABELS: Record<WishStatus, string> = {
  quero: 'Quero',
  adquirido: 'Adquirido',
};

export function nextWishStatus(status: WishStatus): WishStatus {
  return status === 'quero' ? 'adquirido' : 'quero';
}

/** Quero antes de adquirido; dentro do estado, por título. */
export function sortWishes(wishes: WishItem[]): WishItem[] {
  return [...wishes].sort(
    (a, b) =>
      WISH_STATUSES.indexOf(a.status) - WISH_STATUSES.indexOf(b.status) ||
      a.title.localeCompare(b.title, 'pt-BR'),
  );
}
