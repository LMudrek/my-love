import { SyncState } from '../../domain/sync/merge';
import { clearAllState, ImportData, importIntoState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso de dados (T15): exportar, importar, apagar tudo. */

/** Estado completo (títulos + rolês + tombstones) para sync e export. */
export function exportData(deps: CatalogDeps): SyncState {
  const s = deps.state.get();
  return { titles: s.titles, roles: s.roles, deleted: s.deleted };
}

/** Substitui o estado local pelo estado vindo da nuvem (após merge). */
export function replaceAll(deps: CatalogDeps, state: SyncState): void {
  deps.state.set({ titles: state.titles, roles: state.roles, deleted: state.deleted });
}

/**
 * Importa o JSON do MVP 1 ({titles, roles, deleted}) sem duplicar e sem
 * ressuscitar: upsert por id, vence a versão com maior updatedAt, e ids
 * em tombstones (do arquivo ou locais) são descartados (B10).
 */
export function importData(
  deps: CatalogDeps,
  data: ImportData,
): { titles: number; roles: number } {
  const { state, addedTitles, addedRoles } = importIntoState(deps.state.get(), data);
  deps.state.set(state);
  return { titles: addedTitles, roles: addedRoles };
}

/** Apaga tudo localmente com tombstones (H2) — o push leva os tombstones. */
export function clearAll(deps: CatalogDeps): void {
  deps.state.set(clearAllState(deps.state.get(), deps.clock.now()));
}
