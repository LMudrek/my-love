import { COLLECTIONS } from './collections';
import { normalizeSyncState, SyncState } from './merge';

/**
 * Decisões puras do sync (T8): quando dar push, se há dado local a
 * migrar e o texto do rodapé. Domínio puro.
 */

/**
 * Decisão pura de push (REQ-11, H4): há algo a enviar quando o estado
 * atual difere do último enviado OU há um push pendente (ex.: o push
 * anterior falhou). O serviço usa esta função; a comparação é por
 * conteúdo (JSON), nunca por identidade do objeto.
 */
export function shouldPush(
  lastPushedJson: string,
  currentJson: string,
  pushPending: boolean,
): boolean {
  return pushPending || currentJson !== lastPushedJson;
}

/** Há dados locais (qualquer coleção) a migrar para a central nova (B7)? */
export function hasLocalData(state: Partial<SyncState>): boolean {
  const normalized = normalizeSyncState(state);
  return COLLECTIONS.some(({ key }) => (normalized[key] as unknown[]).length > 0);
}

export type SyncMode = 'local' | 'cloud';
export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

/**
 * Texto do rodapé (B9): deriva de mode() + status() + lastSyncAt — nunca
 * afirma "sincronizado" só por estar em modo nuvem.
 */
export function syncFooterText(
  mode: SyncMode,
  status: SyncStatus,
  lastSyncAt: number | null,
): string {
  if (mode !== 'cloud') return 'Os dados ficam só neste navegador';
  if (status === 'syncing') return 'sincronizando…';
  if (status === 'offline') return 'sem conexão — guardando local';
  if (status === 'error') return 'erro de sincronização — tentando de novo';
  return lastSyncAt === null
    ? 'conectado à central — ainda não sincronizado'
    : 'sincronizado na nossa central';
}
