import {
  createVendorItem,
  createWeddingConfig,
  editVendorItem,
  editWeddingConfig,
  NewVendor,
  VendorItem,
  VendorStatus,
} from '../../domain/modules/wedding';
import { removeFromState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso do Casamento (F3): data (singleton), fornecedores
 * manuais com estado cotando/fechado. Sem planilha, sem tarefas. */

/** Salva a data do casamento como configuração singleton sincronizada. */
export function setWeddingDate(deps: CatalogDeps, date: string): void {
  const s = deps.state.get();
  const now = deps.clock.now();
  const current = s.wedding[0];
  const config = current ? editWeddingConfig(current, date, now) : createWeddingConfig(date, now);
  deps.state.set({ ...s, wedding: [config] });
}

export function addVendor(deps: CatalogDeps, data: NewVendor): VendorItem {
  const item = createVendorItem(deps.ids.newId(), data, deps.clock.now());
  const s = deps.state.get();
  deps.state.set({ ...s, vendors: [item, ...s.vendors] });
  return item;
}

export function editVendor(deps: CatalogDeps, id: string, data: NewVendor): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    vendors: s.vendors.map((item) =>
      item.id === id ? editVendorItem(item, data, deps.clock.now()) : item,
    ),
  });
}

/** Avança o estado do fornecedor (cotando → fechado → cotando, cíclico
 * como no artefato), preservando os demais campos. */
export function advanceVendorStatus(deps: CatalogDeps, id: string): void {
  const s = deps.state.get();
  const current = s.vendors.find((item) => item.id === id);
  if (!current) return;
  const next: VendorStatus = current.status === 'cotando' ? 'fechado' : 'cotando';
  editVendor(deps, id, { ...current, status: next });
}

export function removeVendor(deps: CatalogDeps, id: string): void {
  deps.state.set(removeFromState(deps.state.get(), 'vendors', id, deps.clock.now()));
}

/** Salva a estimativa original do casamento inteiro, preservando a data. */
export function setWeddingEstimate(deps: CatalogDeps, estimatedTotalBRL: number | null): void {
  const s = deps.state.get();
  const now = deps.clock.now();
  const current = s.wedding[0];
  const config = current
    ? editWeddingConfig(current, current.date, now, estimatedTotalBRL)
    : createWeddingConfig(null, now, estimatedTotalBRL);
  deps.state.set({ ...s, wedding: [config] });
}
