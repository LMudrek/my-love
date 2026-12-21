// Seed de estado local para os testes E2E: escreve no localStorage ANTES
// da página carregar (via addInitScript), então o app abre já com os
// dados. Os tipos aqui são locais de propósito: os helpers não importam
// nada fora de test/e2e/.
import type { Page } from '@playwright/test';

export type PersonId = 'leonardo' | 'julia';

export interface SeedTitle {
  id?: string;
  title: string;
  kind?: 'filme' | 'serie';
  year?: number;
  posterUrl?: string;
  synopsis?: string;
  whereToWatch?: string;
  source?: 'manual' | 'tvmaze' | 'tmdb';
  externalId?: string;
  wantedBy?: PersonId[];
  wantedAt?: Partial<Record<PersonId, number>>;
  status?: 'quero' | 'assistindo' | 'assistido';
  ratingLeonardo?: number;
  ratingJulia?: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface SeedRole {
  id?: string;
  title: string;
  type?: 'jantar' | 'cinema' | 'em casa' | 'ao ar livre' | 'viagem curta';
  place?: string;
  costBRL?: number;
  date?: string;
  wantedBy?: PersonId[];
  wantedAt?: Partial<Record<PersonId, number>>;
  status?: 'ideia' | 'fazendo' | 'feito';
  createdAt?: number;
  updatedAt?: number;
}

export interface SeedSession {
  coupleId: string;
  memberToken: string;
  person: PersonId;
  code: string;
}

let idCounter = 0;

function nextId(): string {
  idCounter += 1;
  return `e2e-${Date.now()}-${idCounter}`;
}

export function makeTitle(overrides: SeedTitle): Record<string, unknown> {
  return {
    id: nextId(),
    kind: 'serie',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: Date.now(),
    ...overrides,
  };
}

export function makeRole(overrides: SeedRole): Record<string, unknown> {
  return {
    id: nextId(),
    type: 'jantar',
    wantedBy: [],
    status: 'ideia',
    createdAt: Date.now(),
    ...overrides,
  };
}

export function makeAgenda(overrides: Record<string, unknown>): Record<string, unknown> {
  const now = Date.now();
  return {
    id: nextId(),
    title: 'Compromisso',
    date: '2026-12-24',
    time: null,
    type: 'compromisso',
    createdAt: now,
    updatedAt: now,
    fieldAt: { title: now, date: now, time: now, type: now },
    ...overrides,
  };
}

export function makeVendor(overrides: Record<string, unknown>): Record<string, unknown> {
  const now = Date.now();
  return {
    id: nextId(),
    name: 'Fornecedor',
    service: '',
    contact: '',
    totalBRL: null,
    paidBRL: null,
    paidByLeonardoBRL: null,
    paidByJuliaBRL: null,
    estimatedBRL: null,
    dueDate: null,
    notes: '',
    status: 'cotando',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeTrip(overrides: Record<string, unknown>): Record<string, unknown> {
  const now = Date.now();
  return {
    id: nextId(),
    destination: 'Destino',
    country: '',
    date: null,
    budgetBRL: null,
    status: 'desejada',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeWish(overrides: Record<string, unknown>): Record<string, unknown> {
  const now = Date.now();
  return {
    id: nextId(),
    title: 'Desejo',
    who: 'casal',
    priceBRL: null,
    link: '',
    status: 'quero',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeMarket(overrides: Record<string, unknown>): Record<string, unknown> {
  const now = Date.now();
  return {
    id: nextId(),
    title: 'Item',
    quantity: '',
    note: '',
    status: 'para-comprar',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/** Semeia o estado local no localStorage (chave do StoreService). */
export async function seedState(
  page: Page,
  state: {
    titles?: Record<string, unknown>[];
    roles?: Record<string, unknown>[];
    agenda?: Record<string, unknown>[];
    wedding?: Record<string, unknown>[];
    vendors?: Record<string, unknown>[];
    trips?: Record<string, unknown>[];
    wishes?: Record<string, unknown>[];
    market?: Record<string, unknown>[];
    incomes?: Record<string, unknown>[];
    expenses?: Record<string, unknown>[];
  },
): Promise<void> {
  const stored = {
    titles: state.titles ?? [],
    roles: state.roles ?? [],
    agenda: state.agenda ?? [],
    wedding: state.wedding ?? [],
    vendors: state.vendors ?? [],
    trips: state.trips ?? [],
    incomes: state.incomes ?? [],
    expenses: state.expenses ?? [],
    wishes: state.wishes ?? [],
    market: state.market ?? [],
    deleted: [],
  };
  await page.addInitScript((s) => {
    // Só semeia se ainda não há estado: addInitScript roda em todo
    // reload, e reaplicar o seed apagava o que o teste fez (ex.: as
    // notas 1-5 sumiam depois do page.reload()).
    if (localStorage.getItem('central-do-casal-mvp1-v1') === null) {
      localStorage.setItem('central-do-casal-mvp1-v1', JSON.stringify(s));
    }
  }, stored);
}

/** Semeia a sessão da central no localStorage (chave do SyncService). */
export async function seedSession(page: Page, session: SeedSession): Promise<void> {
  await page.addInitScript((s) => {
    localStorage.setItem('central-do-casal-couple-v1', JSON.stringify(s));
  }, session);
}

/** Limpa o localStorage e recarrega (estado limpo no meio do teste). */
export async function clearState(page: Page): Promise<void> {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
}
