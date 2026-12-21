import { test, expect } from '@playwright/test';
import { blockTvMaze, mockTvMaze, TVMAZE_DUNA_FIXTURE } from './helpers/mocks';
import { openTab } from './helpers/navigation';

test('Buscar série com TVMaze mockado e adicionar', async ({ page }) => {
  await mockTvMaze(page, TVMAZE_DUNA_FIXTURE);
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await page.getByLabel('Buscar série').fill('Duna');
  await page.getByRole('button', { name: 'Buscar' }).click();

  const results = page.locator('ul.results li.result');
  await expect(results).toHaveCount(2);
  await expect(results.first().getByRole('img', { name: 'Pôster de Duna' })).toBeVisible();

  await results.first().getByRole('button', { name: 'Adicionar' }).click();
  await expect(results).toHaveCount(1);

  // O título entra na lista (grupo "Ainda sem marcação" — ver o fix do
  // ciclo TDD desta evolução: sem grupo próprio, o item recém-adicionado
  // não aparece em nenhuma lista).
  const group = page
    .locator('section.list-group')
    .filter({ has: page.getByRole('heading', { name: 'Ainda sem marcação' }) });
  await expect(group.getByRole('heading', { name: 'Duna' })).toBeVisible();
});

test('Busca real na TVMaze traz resultados', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await page.getByLabel('Buscar série').fill('The Last of Us');
  await page.getByRole('button', { name: 'Buscar' }).click();

  const results = page.locator('ul.results li.result');
  await expect(results.first()).toBeVisible();
  await expect(results.first().locator('strong')).not.toBeEmpty();
  await expect(results.first().getByRole('button', { name: 'Adicionar' })).toBeVisible();

  const addedName = (await results.first().locator('strong').textContent()) ?? '';
  const countBefore = await results.count();
  await results.first().getByRole('button', { name: 'Adicionar' }).click();
  // O resultado some da lista de busca e o título aparece na lista.
  await expect(results).toHaveCount(countBefore - 1);
  const group = page
    .locator('section.list-group')
    .filter({ has: page.getByRole('heading', { name: 'Ainda sem marcação' }) });
  await expect(group.getByRole('heading', { name: addedName.trim() })).toBeVisible();
});

test('Busca sem resultado', async ({ page }) => {
  await mockTvMaze(page, []);
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await page.getByLabel('Buscar série').fill('zzzzqqqq');
  await page.getByRole('button', { name: 'Buscar' }).click();

  await expect(page.getByText('Nada encontrado com esse nome. Confira a grafia ou adicione manual.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('TVMaze fora do ar mostra erro com role=alert', async ({ page }) => {
  await blockTvMaze(page);
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await page.getByLabel('Buscar série').fill('Duna');
  await page.getByRole('button', { name: 'Buscar' }).click();

  await expect(page.getByRole('alert')).toHaveText(
    'Não consegui buscar agora. Tente de novo ou adicione manual.',
  );

  // O cadastro manual continua funcionando mesmo com a busca fora do ar.
  await page.getByText('Adicionar manual (filme ou série)').click();
  await page.getByLabel('Título').fill('Duna 2');
  await page.getByLabel('Tipo').selectOption('filme');
  await page.getByRole('button', { name: 'Adicionar à lista' }).click();
  const group = page
    .locator('section.list-group')
    .filter({ has: page.getByRole('heading', { name: 'Ainda sem marcação' }) });
  await expect(group.getByRole('heading', { name: 'Duna 2' })).toBeVisible();
});

test('Busca com menos de 2 caracteres não dispara', async ({ page }) => {
  let requests = 0;
  page.on('request', (req) => {
    if (req.url().includes('api.tvmaze.com')) requests += 1;
  });
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await page.getByLabel('Buscar série').fill('D');
  await expect(page.getByRole('button', { name: 'Buscar' })).toBeDisabled();
  await page.waitForTimeout(500);
  expect(requests).toBe(0);
  await expect(page.locator('ul.results')).toHaveCount(0);
});
