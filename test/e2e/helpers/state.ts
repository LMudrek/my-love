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

/** Semeia títulos e rolês no localStorage (chave do StoreService). */
export async function seedState(
  page: Page,
  state: { titles?: Record<string, unknown>[]; roles?: Record<string, unknown>[] },
): Promise<void> {
  const stored = { titles: state.titles ?? [], roles: state.roles ?? [], deleted: [] };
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
