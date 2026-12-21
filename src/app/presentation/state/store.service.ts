import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { CatalogDeps } from '@application/catalog/catalog-state';
import {
  addRole as addRoleUseCase,
  NewRole,
  removeRole as removeRoleUseCase,
  setRoleStatus as setRoleStatusUseCase,
  toggleRoleWanted as toggleRoleWantedUseCase,
} from '@application/catalog/role-use-cases';
import {
  addTitle as addTitleUseCase,
  NewTitle,
  removeTitle as removeTitleUseCase,
  setTitleRating as setTitleRatingUseCase,
  setTitleStatus as setTitleStatusUseCase,
  setTitleWhereToWatch as setTitleWhereToWatchUseCase,
  toggleTitleWanted as toggleTitleWantedUseCase,
} from '@application/catalog/title-use-cases';
import {
  clearAll as clearAllUseCase,
  exportData,
  importData,
  replaceAll as replaceAllUseCase,
} from '@application/data/data-use-cases';
import {
  addAgenda as addAgendaUseCase,
  editAgenda as editAgendaUseCase,
  removeAgenda as removeAgendaUseCase,
} from '@application/modules/agenda-use-cases';
import {
  addVendor as addVendorUseCase,
  advanceVendorStatus as advanceVendorStatusUseCase,
  editVendor as editVendorUseCase,
  removeVendor as removeVendorUseCase,
  setWeddingDate as setWeddingDateUseCase,
  setWeddingEstimate as setWeddingEstimateUseCase,
} from '@application/modules/wedding-use-cases';
import {
  addTrip as addTripUseCase,
  advanceTripStatus as advanceTripStatusUseCase,
  editTrip as editTripUseCase,
  removeTrip as removeTripUseCase,
} from '@application/modules/trips-use-cases';
import {
  addWish as addWishUseCase,
  advanceWishStatus as advanceWishStatusUseCase,
  editWish as editWishUseCase,
  removeWish as removeWishUseCase,
} from '@application/modules/wishes-use-cases';
import {
  addMarketItem as addMarketItemUseCase,
  advanceMarketStatus as advanceMarketStatusUseCase,
  completePurchase as completePurchaseUseCase,
  editMarket as editMarketUseCase,
  removeMarketItem as removeMarketItemUseCase,
} from '@application/modules/market-use-cases';
import {
  addExpense as addExpenseUseCase,
  editExpense as editExpenseUseCase,
  removeExpense as removeExpenseUseCase,
  removeIncome as removeIncomeUseCase,
  saveIncome as saveIncomeUseCase,
} from '@application/modules/finance-use-cases';
import { loadExamples as loadExamplesUseCase } from '@application/seed/load-examples';
import { AgendaItem, NewAgenda } from '@domain/modules/agenda';
import { NewVendor, VendorItem } from '@domain/modules/wedding';
import { NewTrip, TripItem } from '@domain/modules/trips';
import { NewWish, WishItem } from '@domain/modules/wishes';
import { MarketItem, NewMarket } from '@domain/modules/market';
import { ExpenseItem, IncomeItem, NewExpense, NewIncome } from '@domain/modules/finance';
import { deriveRoleLists, deriveTitleLists } from '@domain/catalog/matching';
import { PersonId } from '@domain/catalog/person';
import { RoleItem, RoleStatus } from '@domain/catalog/role';
import { TitleItem, TitleStatus } from '@domain/catalog/title';
import { SyncState } from '@domain/sync/merge';
import { ImportData } from '@domain/sync/tombstones';
import { CLOCK, ID_GENERATOR, TITLE_REPOSITORY } from './ports.tokens';

/**
 * Casca fina do estado (T14): guarda o signal, persiste a cada mudança
 * e delega toda intenção aos casos de uso da aplicação (T15). Nenhuma
 * regra de domínio mora aqui — componentes falam com as facades (T16),
 * nunca direto com este serviço (lint prova).
 */
@Injectable({ providedIn: 'root' })
export class StoreService {
  // Portas injetadas por token (T21): o adaptador é escolhido no
  // composition root (app.config.ts), não aqui.
  private readonly repository = inject(TITLE_REPOSITORY);
  private readonly clock = inject(CLOCK);
  private readonly ids = inject(ID_GENERATOR);

  private readonly state = signal<SyncState>(this.repository.loadState());

  private readonly deps: CatalogDeps = {
    state: {
      get: () => this.state(),
      set: (s) => this.state.set(s),
    },
    clock: this.clock,
    ids: this.ids,
  };

  /** Estado completo (SyncStateV2) — o SyncService observa este sinal
   * para agendar push de qualquer coleção, não só títulos/rolês. */
  readonly syncState = computed(() => this.state());
  readonly titles = computed(() => this.state().titles);
  readonly roles = computed(() => this.state().roles);
  readonly agenda = computed(() => this.state().agenda);
  readonly wedding = computed(() => this.state().wedding);
  readonly vendors = computed(() => this.state().vendors);
  readonly trips = computed(() => this.state().trips);
  readonly incomes = computed(() => this.state().incomes);
  readonly expenses = computed(() => this.state().expenses);
  readonly wishes = computed(() => this.state().wishes);
  readonly market = computed(() => this.state().market);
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

  // ---- Agenda ----
  addAgenda(data: NewAgenda): AgendaItem {
    return addAgendaUseCase(this.deps, data);
  }

  editAgenda(id: string, data: NewAgenda): void {
    editAgendaUseCase(this.deps, id, data);
  }

  removeAgenda(id: string): void {
    removeAgendaUseCase(this.deps, id);
  }

  // ---- Casamento ----
  setWeddingDate(date: string): void {
    setWeddingDateUseCase(this.deps, date);
  }

  setWeddingEstimate(estimatedTotalBRL: number | null): void {
    setWeddingEstimateUseCase(this.deps, estimatedTotalBRL);
  }

  addVendor(data: NewVendor): VendorItem {
    return addVendorUseCase(this.deps, data);
  }

  editVendor(id: string, data: NewVendor): void {
    editVendorUseCase(this.deps, id, data);
  }

  advanceVendorStatus(id: string): void {
    advanceVendorStatusUseCase(this.deps, id);
  }

  removeVendor(id: string): void {
    removeVendorUseCase(this.deps, id);
  }

  // ---- Viagens (F4) ----
  addTrip(data: NewTrip): TripItem {
    return addTripUseCase(this.deps, data);
  }
  editTrip(id: string, data: NewTrip): void {
    editTripUseCase(this.deps, id, data);
  }
  advanceTripStatus(id: string): void {
    advanceTripStatusUseCase(this.deps, id);
  }
  removeTrip(id: string): void {
    removeTripUseCase(this.deps, id);
  }

  // ---- Desejos (F4) ----
  addWish(data: NewWish): WishItem {
    return addWishUseCase(this.deps, data);
  }
  editWish(id: string, data: NewWish): void {
    editWishUseCase(this.deps, id, data);
  }
  advanceWishStatus(id: string): void {
    advanceWishStatusUseCase(this.deps, id);
  }
  removeWish(id: string): void {
    removeWishUseCase(this.deps, id);
  }

  // ---- Mercado (F4) ----
  addMarketItem(data: NewMarket): MarketItem {
    return addMarketItemUseCase(this.deps, data);
  }
  editMarketItem(id: string, data: NewMarket): void {
    editMarketUseCase(this.deps, id, data);
  }
  advanceMarketStatus(id: string): void {
    advanceMarketStatusUseCase(this.deps, id);
  }
  removeMarketItem(id: string): void {
    removeMarketItemUseCase(this.deps, id);
  }
  completePurchase(): number {
    return completePurchaseUseCase(this.deps);
  }

  // ---- Renda + Gastos (F5) ----
  saveIncome(data: NewIncome): IncomeItem {
    return saveIncomeUseCase(this.deps, data);
  }
  removeIncome(id: string): void {
    removeIncomeUseCase(this.deps, id);
  }
  addExpense(data: NewExpense): ExpenseItem {
    return addExpenseUseCase(this.deps, data);
  }
  editExpense(id: string, data: NewExpense): void {
    editExpenseUseCase(this.deps, id, data);
  }
  removeExpense(id: string): void {
    removeExpenseUseCase(this.deps, id);
  }

  // ---- Sincronização / migração ----

  /** Estado completo (SyncStateV2) para sync e export. */
  exportState(): SyncState {
    return exportData(this.deps);
  }

  /** Substitui o estado local pelo estado vindo da nuvem (após merge). */
  replaceAll(state: SyncState): void {
    replaceAllUseCase(this.deps, state);
  }

  importJson(data: ImportData): { titles: number; roles: number; total: number } {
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
