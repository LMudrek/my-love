import { computed, effect, Injectable, signal } from '@angular/core';
import { deriveRoleLists, deriveTitleLists } from '../../domain/catalog/matching';
import { PersonId } from '../../domain/catalog/person';
import {
  RoleItem,
  RoleStatus,
  RoleType,
  setRoleStatus,
  toggleRoleWanted,
} from '../../domain/catalog/role';
import {
  rateTitle,
  setTitleStatus,
  setTitleWhereToWatch,
  TitleItem,
  TitleStatus,
  toggleTitleWanted,
} from '../../domain/catalog/title';
import { SyncState } from '../../domain/sync/merge';
import { clearAllState, importIntoState } from '../../domain/sync/tombstones';
import { parseStoredState } from '../../domain/sync/validation';

const STORAGE_KEY = 'central-do-casal-mvp1-v1';

type StoredState = SyncState;

function load(): StoredState {
  try {
    // Validação de forma na borda (T9): corrompido vira vazio, item
    // inválido é derrubado sozinho — nunca `JSON.parse(...) as T`.
    return parseStoredState(localStorage.getItem(STORAGE_KEY));
  } catch {
    return { titles: [], roles: [], deleted: [] };
  }
}

/** Id local de item novo. A T11 move isto para o adaptador
 * `infrastructure/system/crypto-id.generator.ts` (porta IdGenerator). */
function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Fonte única de verdade do MVP 1. Dados só no navegador (localStorage),
 * sem conta, sem senha, sem servidor. A regra de "os dois marcaram →
 * vai para a lista de juntos" é derivada (deriveTitleLists /
 * deriveRoleLists), nunca guardada à mão.
 */
@Injectable({ providedIn: 'root' })
export class StoreService {
  private readonly state = signal<StoredState>(load());

  readonly titles = computed(() => this.state().titles);
  readonly roles = computed(() => this.state().roles);
  readonly titleLists = computed(() => deriveTitleLists(this.state().titles));
  readonly roleLists = computed(() => deriveRoleLists(this.state().roles));

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state()));
      } catch {
        // Armazenamento cheio/indisponível: o app continua em memória.
      }
    });
  }

  // ---- Títulos ----
  addTitle(data: Omit<TitleItem, 'id' | 'wantedBy' | 'status' | 'createdAt'>): TitleItem {
    const item: TitleItem = {
      ...data,
      id: newId(),
      wantedBy: [],
      status: 'quero',
      createdAt: Date.now(),
    };
    this.state.update((s) => ({ ...s, titles: [item, ...s.titles] }));
    return item;
  }

  toggleTitleWanted(id: string, person: PersonId): void {
    this.updateTitle(id, (t) => toggleTitleWanted(t, person, Date.now()));
  }

  setTitleStatus(id: string, status: TitleStatus): void {
    this.updateTitle(id, (t) => setTitleStatus(t, status));
  }

  setTitleRating(id: string, person: PersonId, stars: number): void {
    // A UI só oferece estrelas 1–5 em status `assistido`; o clamp
    // preserva o comportamento anterior para qualquer outro chamador e
    // o agregado (rateTitle) protege o invariante.
    const rating = Math.min(5, Math.max(1, Math.round(stars)));
    const current = this.state().titles.find((t) => t.id === id);
    if (!current || current.status !== 'assistido') return;
    this.updateTitle(id, (t) => rateTitle(t, person, rating));
  }

  setTitleWhereToWatch(id: string, whereToWatch: string): void {
    this.updateTitle(id, (t) => setTitleWhereToWatch(t, whereToWatch));
  }

  removeTitle(id: string): void {
    this.state.update((s) => ({
      ...s,
      titles: s.titles.filter((t) => t.id !== id),
      deleted: [...s.deleted, { id, kind: 'title' as const, deletedAt: Date.now() }],
    }));
  }

  private updateTitle(id: string, fn: (t: TitleItem) => TitleItem): void {
    this.state.update((s) => ({
      ...s,
      titles: s.titles.map((t) =>
        t.id === id ? { ...fn(t), updatedAt: Date.now() } : t,
      ),
    }));
  }

  // ---- Rolês ----
  addRole(data: {
    title: string;
    type: RoleType;
    place?: string;
    costBRL?: number;
    date?: string;
  }): RoleItem {
    const item: RoleItem = {
      ...data,
      id: newId(),
      wantedBy: [],
      status: 'ideia',
      createdAt: Date.now(),
    };
    this.state.update((s) => ({ ...s, roles: [item, ...s.roles] }));
    return item;
  }

  toggleRoleWanted(id: string, person: PersonId): void {
    this.updateRole(id, (r) => toggleRoleWanted(r, person, Date.now()));
  }

  setRoleStatus(id: string, status: RoleStatus): void {
    this.updateRole(id, (r) => setRoleStatus(r, status));
  }

  removeRole(id: string): void {
    this.state.update((s) => ({
      ...s,
      roles: s.roles.filter((r) => r.id !== id),
      deleted: [...s.deleted, { id, kind: 'role' as const, deletedAt: Date.now() }],
    }));
  }

  private updateRole(id: string, fn: (r: RoleItem) => RoleItem): void {
    this.state.update((s) => ({
      ...s,
      roles: s.roles.map((r) => (r.id === id ? { ...fn(r), updatedAt: Date.now() } : r)),
    }));
  }

  // ---- Sincronização / migração ----

  /** Estado completo (títulos + rolês + tombstones) para sync e export. */
  exportState(): SyncState {
    const s = this.state();
    return { titles: s.titles, roles: s.roles, deleted: s.deleted };
  }

  /** Substitui o estado local pelo estado vindo da nuvem (após merge). */
  replaceAll(state: SyncState): void {
    this.state.set({ titles: state.titles, roles: state.roles, deleted: state.deleted });
  }

  /**
   * Importa o JSON do MVP 1 ({titles, roles, deleted}) sem duplicar e sem
   * ressuscitar: upsert por id, vence a versão com maior updatedAt, e
   * ids em tombstones (do arquivo ou locais) são descartados (B10).
   */
  importJson(data: {
    titles?: TitleItem[];
    roles?: RoleItem[];
    deleted?: SyncState['deleted'];
  }): { titles: number; roles: number } {
    const { state, addedTitles, addedRoles } = importIntoState(this.state(), data);
    this.state.set(state);
    return { titles: addedTitles, roles: addedRoles };
  }

  /** Preenche o app com exemplos para ver a lógica funcionando. */
  loadExamples(): void {
    const now = Date.now();
    const titles: TitleItem[] = [
      {
        id: newId(),
        title: 'Exemplo: uma série que os dois querem ver',
        kind: 'serie',
        source: 'manual',
        wantedBy: ['leonardo', 'julia'],
        status: 'quero',
        createdAt: now,
      },
      {
        id: newId(),
        title: 'Exemplo: um filme só do Leo',
        kind: 'filme',
        source: 'manual',
        wantedBy: ['leonardo'],
        status: 'quero',
        createdAt: now,
      },
    ];
    const roles: RoleItem[] = [
      {
        id: newId(),
        title: 'Exemplo: jantar no nosso lugar favorito',
        type: 'jantar',
        place: 'A combinar',
        wantedBy: ['leonardo', 'julia'],
        status: 'ideia',
        createdAt: now,
      },
    ];
    this.state.update((s) => ({ ...s, titles: [...titles, ...s.titles], roles: [...roles, ...s.roles] }));
  }

  /** Apaga tudo localmente com tombstones (H2) — o push leva os tombstones. */
  clearAll(): void {
    this.state.set(clearAllState(this.state()));
  }
}
