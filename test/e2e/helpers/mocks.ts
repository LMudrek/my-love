// Mocks da TVMaze para os testes E2E (AD-005): a busca externa é mockada
// por padrão (determinismo + limite de 20 req/10s por IP); exatamente 1
// cenário usa a TVMaze real. O bloqueio simula a TVMaze fora do ar (REQ-13).
import type { Page } from '@playwright/test';

/** Um show no formato real da API da TVMaze (`GET /search/shows`). */
export interface TvMazeShowFixture {
  id: number;
  name: string;
  premiered?: string;
  poster?: string;
  summary?: string;
}

/** 2 resultados fixos para a busca "Duna". */
export const TVMAZE_DUNA_FIXTURE: TvMazeShowFixture[] = [
  {
    id: 1,
    name: 'Duna',
    premiered: '2021-10-22',
    poster: 'https://static.tvmaze.com/uploads/images/medium_portrait/1/1.jpg',
    summary: '<p>Uma saga no deserto de Arrakis.</p>',
  },
  {
    id: 2,
    name: 'Duna: Parte Dois',
    premiered: '2024-03-01',
    poster: 'https://static.tvmaze.com/uploads/images/medium_portrait/2/2.jpg',
    summary: '<p>A continuação da saga.</p>',
  },
];

// PNG 1x1 transparente: os pôsteres do fixture não existem no CDN real;
// sem isso o <img> ficaria quebrado e o teste dependeria da rede.
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function toApiResponse(shows: TvMazeShowFixture[]): unknown[] {
  return shows.map((s) => ({
    show: {
      id: s.id,
      name: s.name,
      premiered: s.premiered,
      image: s.poster ? { medium: s.poster } : undefined,
      summary: s.summary,
    },
  }));
}

/** Responde à busca da TVMaze com os shows do fixture. */
export async function mockTvMaze(page: Page, shows: TvMazeShowFixture[]): Promise<void> {
  await page.route('**/api.tvmaze.com/search/shows*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(toApiResponse(shows)),
    }),
  );
  await page.route('**/static.tvmaze.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL_PNG }),
  );
}

/** Aborta as requisições à TVMaze (simula o serviço fora do ar). */
export async function blockTvMaze(page: Page): Promise<void> {
  await page.route('**/api.tvmaze.com/**', (route) => route.abort());
}
