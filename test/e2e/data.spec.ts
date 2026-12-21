import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, twoContexts } from './helpers/central';
import { cardIn, listGroup } from './helpers/lists';
import { makeRole, makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

const FIXTURES = path.join(process.cwd(), 'test', 'e2e', 'fixtures');

test('Exportar JSON', async ({ page }) => {
  await seedState(page, {
    titles: [
      makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] }),
      makeTitle({ title: 'Interestelar', kind: 'filme', wantedBy: ['julia'] }),
    ],
    roles: [makeRole({ title: 'Jantar italiano', type: 'jantar', wantedBy: ['leonardo'] })],
  });
  await page.goto('/');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar meus dados' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('central-do-casal-mvp1.json');

  const filePath = await download.path();
  const data = JSON.parse(await readFile(filePath as string, 'utf-8')) as {
    version: number;
    titles: unknown[];
    roles: unknown[];
    agenda: unknown[];
    deleted: unknown[];
  };
  // Export v2 (F3): versão + todas as coleções do SyncStateV2.
  expect(data.version).toBe(2);
  expect(data.titles).toHaveLength(2);
  expect(data.roles).toHaveLength(1);
  expect(Array.isArray(data.agenda)).toBe(true);
  expect(Array.isArray(data.deleted)).toBe(true);
});

test('Importar JSON válido', async ({ page }) => {
  await page.goto('/');

  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, 'import-valid.json'));
  await expect(page.locator('section.couple').getByRole('status')).toHaveText(
    'Importação concluída: 1 título(s) e 1 rolê(s) novo(s).',
  );
  await openTab(page, 'Filmes e séries');
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')).toBeVisible();
  await page.getByRole('button', { name: 'Rolês', exact: true }).click();
  await expect(cardIn(listGroup(page, 'Só a Júlia quer'), 'Jantar italiano')).toBeVisible();
});

test('Importar JSON inválido', async ({ page }) => {
  await seedState(page, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] })],
  });
  await page.goto('/');

  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, 'import-invalid.json'));
  await expect(page.getByRole('alert')).toHaveText(
    'Não consegui importar esse arquivo. Escolha o JSON exportado pelo app e tente de novo.',
  );
  await openTab(page, 'Filmes e séries');
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')).toBeVisible();
});

test('Rodapé não mente sobre o sync', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await pageA.goto('/');
  await pageB.goto('/');

  await expect(pageA.locator('footer')).toContainText('Os dados ficam só neste navegador');

  const code = await createCentral(pageA, 'leonardo');
  await expect(pageA.locator('footer')).toContainText('sincronizado na nossa central');

  await joinCentral(pageB, code, 'julia');
  await pageB.context().setOffline(true);
  await expect(pageB.locator('footer')).toContainText('sem conexão — guardando local');

  // Erro do servidor (500 no /api/sync): o rodapé diz que deu erro.
  // A rota entra ANTES de voltar online: o evento `online` dispara o
  // pullThenPush sozinho, e instalar a rota depois corria com esse
  // sync real (que terminava "sincronizado" por cima do clique).
  await pageB.route(
    // `*` no fim: a URL do sync carrega ?cid=<uuid> (correlation
    // id da fase Observability); sem ele a rota não intercepta.
    '**/central-do-casal-api.leoonardomudrek.workers.dev/api/sync*',
    (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'falhou' }),
      }),
  );
  await pageB.context().setOffline(false);
  await expect(pageB.locator('footer')).toContainText('erro de sincronização — tentando de novo');
});
