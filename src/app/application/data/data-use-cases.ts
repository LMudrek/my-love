import { normalizeSyncState, SyncState } from '../../domain/sync/merge';
import { clearAllState, ImportData, importIntoState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso de dados (T15 + F3): exportar, importar, apagar tudo. */

/** Estado completo (SyncStateV2) para sync. */
export function exportData(deps: CatalogDeps): SyncState {
  return normalizeSyncState(deps.state.get());
}

/** Arquivo de export v2: estado completo + versão (import aceita v1 e v2). */
export function exportFileData(deps: CatalogDeps): { version: 2 } & SyncState {
  return { version: 2, ...exportData(deps) };
}

/** Substitui o estado local pelo estado vindo da nuvem (após merge). */
export function replaceAll(deps: CatalogDeps, state: Partial<SyncState>): void {
  deps.state.set(normalizeSyncState(state));
}

/**
 * Importa JSON exportado (v1 antigo ou v2) sem duplicar e sem
 * ressuscitar: upsert por id, vence a versão com maior updatedAt, e ids
 * em tombstones (do arquivo ou locais) são descartados (B10), em todas
 * as coleções.
 */
export function importData(
  deps: CatalogDeps,
  data: ImportData,
): { titles: number; roles: number; total: number } {
  const { state, addedTitles, addedRoles, addedTotal } = importIntoState(
    deps.state.get(),
    data,
    deps.clock.now(),
  );
  deps.state.set(state);
  return { titles: addedTitles, roles: addedRoles, total: addedTotal };
}

/** Apaga tudo localmente com tombstones (H2) — o push leva os tombstones. */
export function clearAll(deps: CatalogDeps): void {
  deps.state.set(clearAllState(deps.state.get(), deps.clock.now()));
}
