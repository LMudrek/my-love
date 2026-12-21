import { SyncState } from '../../domain/sync/merge';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';

/**
 * Porta de estado do catálogo para os casos de uso (T15): quem guarda o
 * estado (signal no StoreService, objeto em memória nos testes) é detalhe
 * da apresentação; o caso de uso só lê e substitui o estado inteiro,
 * sempre com objetos novos (imutável, como o merge espera).
 */
export interface CatalogState {
  get(): SyncState;
  set(state: SyncState): void;
}

export interface CatalogDeps {
  state: CatalogState;
  clock: Clock;
  ids: IdGenerator;
}
