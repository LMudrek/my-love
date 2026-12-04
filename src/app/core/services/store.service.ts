import { computed, effect, Injectable, signal } from '@angular/core';
import { deriveRoleLists, deriveTitleLists } from '../logic';
import {
  newId,
  PersonId,
  RoleItem,
  RoleStatus,
  RoleType,
  TitleItem,
  TitleKind,
  TitleStatus,
  toggleWanted,
} from '../models';

const STORAGE_KEY = 'central-do-casal-mvp1-v1';

interface StoredState {
  titles: TitleItem[];
  roles: RoleItem[];
}

function load(): StoredState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { titles: [], roles: [] };
    const parsed = JSON.parse(raw) as StoredState;
    return { titles: parsed.titles ?? [], roles: parsed.roles ?? [] };
  } catch {
    return { titles: [], roles: [] };
  }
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
    this.updateTitle(id, (t) => ({ ...t, wantedBy: toggleWanted(t.wantedBy, person) }));
  }

  setTitleStatus(id: string, status: TitleStatus): void {
    this.updateTitle(id, (t) => ({ ...t, status }));
  }

  setTitleRating(id: string, person: PersonId, stars: number): void {
    const rating = Math.min(5, Math.max(1, Math.round(stars)));
    this.updateTitle(id, (t) =>
      person === 'leonardo' ? { ...t, ratingLeonardo: rating } : { ...t, ratingJulia: rating },
    );
  }

  setTitleWhereToWatch(id: string, whereToWatch: string): void {
    this.updateTitle(id, (t) => ({ ...t, whereToWatch: whereToWatch.trim() || undefined }));
  }

  removeTitle(id: string): void {
    this.state.update((s) => ({ ...s, titles: s.titles.filter((t) => t.id !== id) }));
  }

  private updateTitle(id: string, fn: (t: TitleItem) => TitleItem): void {
    this.state.update((s) => ({
      ...s,
      titles: s.titles.map((t) => (t.id === id ? fn(t) : t)),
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
    this.updateRole(id, (r) => ({ ...r, wantedBy: toggleWanted(r.wantedBy, person) }));
  }

  setRoleStatus(id: string, status: RoleStatus): void {
    this.updateRole(id, (r) => ({ ...r, status }));
  }

  removeRole(id: string): void {
    this.state.update((s) => ({ ...s, roles: s.roles.filter((r) => r.id !== id) }));
  }

  private updateRole(id: string, fn: (r: RoleItem) => RoleItem): void {
    this.state.update((s) => ({
      ...s,
      roles: s.roles.map((r) => (r.id === id ? fn(r) : r)),
    }));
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
    this.state.update((s) => ({ titles: [...titles, ...s.titles], roles: [...roles, ...s.roles] }));
  }

  clearAll(): void {
    this.state.set({ titles: [], roles: [] });
  }
}
