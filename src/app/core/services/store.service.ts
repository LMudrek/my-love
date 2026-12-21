import { computed, effect, Injectable, signal } from '@angular/core';
import { CatalogDeps } from '../../application/catalog/catalog-state';
import {
  addRole as addRoleUseCase,
  NewRole,
  removeRole as removeRoleUseCase,
  setRoleStatus as setRoleStatusUseCase,
  toggleRoleWanted as toggleRoleWantedUseCase,
} from '../../application/catalog/role-use-cases';
import {
  addTitle as addTitleUseCase,
  NewTitle,
  removeTitle as removeTitleUseCase,
  setTitleRating as setTitleRatingUseCase,
  setTitleStatus as setTitleStatusUseCase,
  setTitleWhereToWatch as setTitleWhereToWatchUseCase,
  toggleTitleWanted as toggleTitleWantedUseCase,
} from '../../application/catalog/title-use-cases';
import {
  clearAll as clearAllUseCase,
  exportData,
  importData,
  replaceAll as replaceAllUseCase,
} from '../../application/data/data-use-cases';
import { loadExamples as loadExamplesUseCase } from '../../application/seed/load-examples';
import { deriveRoleLists, deriveTitleLists } from '../../domain/catalog/matching';
import { PersonId } from '../../domain/catalog/person';
import { RoleItem, RoleStatus } from '../../domain/catalog/role';
import { TitleItem, TitleStatus } from '../../domain/catalog/title';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';
import { TitleRepository } from '../../domain/ports/title-repository.port';
import { SyncState } from '../../domain/sync/merge';
import { ImportData } from '../../domain/sync/tombstones';
import { LocalStorageTitleRepository } from '../../infrastructure/storage/local-storage-title.repository';
import { CryptoIdGenerator } from '../../infrastructure/system/crypto-id.generator';
import { SystemClock } from '../../infrastructure/system/system-clock';

/**
 * Casca fina do estado (T14): guarda o signal, persiste a cada mudança
 * e delega toda intenção aos casos de uso da aplicação (T15). Nenhuma
 * regra de domínio mora aqui — componentes falam com as facades (T16),
 * nunca direto com este serviço (lint prova).
 */
@Injectable({ providedIn: 'root' })
export class StoreService {
  // Portas (T10) com adaptadores atuais (T11): persistência local,
  // relógio e ids são detalhe substituível, não global solto.
  private readonly repository: TitleRepository = new LocalStorageTitleRepository();
  private readonly clock: Clock = new SystemClock();
  private readonly ids: IdGenerator = new CryptoIdGenerator();

  private readonly state = signal<SyncState>(this.repository.loadState());

  private readonly deps: CatalogDeps = {
    state: {
      get: () => this.state(),
      set: (s) => this.state.set(s),
    },
    clock: this.clock,
    ids: this.ids,
  };

  readonly titles = computed(() => this.state().titles);
  readonly roles = computed(() => this.state().roles);
  readonly titleLists = computed(() => deriveTitleLists(this.state().titles));
  readonly roleLists = computed(() => deriveRoleLists(this.state().roles));

  constructor() {
    effect(() => {
      this.repository.saveState(this.state());
    });
  }

  // ---- Títulos ----
  addTitle(data: NewTitle): TitleItem {
    return addTitleUseCase(this.deps, data);
  }

  toggleTitleWanted(id: string, person: PersonId): void {
    toggleTitleWantedUseCase(this.deps, id, person);
  }

  setTitleStatus(id: string, status: TitleStatus): void {
    setTitleStatusUseCase(this.deps, id, status);
  }

  setTitleRating(id: string, person: PersonId, stars: number): void {
    setTitleRatingUseCase(this.deps, id, person, stars);
  }

  setTitleWhereToWatch(id: string, whereToWatch: string): void {
    setTitleWhereToWatchUseCase(this.deps, id, whereToWatch);
  }

  removeTitle(id: string): void {
    removeTitleUseCase(this.deps, id);
  }

  // ---- Rolês ----
  addRole(data: NewRole): RoleItem {
    return addRoleUseCase(this.deps, data);
  }

  toggleRoleWanted(id: string, person: PersonId): void {
    toggleRoleWantedUseCase(this.deps, id, person);
  }

  setRoleStatus(id: string, status: RoleStatus): void {
    setRoleStatusUseCase(this.deps, id, status);
  }

  removeRole(id: string): void {
    removeRoleUseCase(this.deps, id);
  }

  // ---- Sincronização / migração ----

  /** Estado completo (títulos + rolês + tombstones) para sync e export. */
  exportState(): SyncState {
    return exportData(this.deps);
  }

  /** Substitui o estado local pelo estado vindo da nuvem (após merge). */
  replaceAll(state: SyncState): void {
    replaceAllUseCase(this.deps, state);
  }

  importJson(data: ImportData): { titles: number; roles: number } {
    return importData(this.deps, data);
  }

  /** Preenche o app com exemplos para ver a lógica funcionando. */
  loadExamples(): void {
    loadExamplesUseCase(this.deps);
  }

  /** Apaga tudo localmente com tombstones (H2) — o push leva os tombstones. */
  clearAll(): void {
    clearAllUseCase(this.deps);
  }
}
