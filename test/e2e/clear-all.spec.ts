import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, syncBoth, syncNow, twoContexts } from './helpers/central';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { cardIn, listGroup } from './helpers/lists';
import { makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Apagar tudo num aparelho não ressuscita no outro', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await seedState(pageA, {
    titles: [
      makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] }),
      makeTitle({ title: 'Interestelar', kind: 'filme', wantedBy: ['leonardo'] }),
      makeTitle({ title: 'Blade Runner', kind: 'filme', wantedBy: ['leonardo'] }),
    ],
  });
  await pageA.goto('/');
  await pageB.goto('/');

  const code = await createCentral(pageA, 'leonardo');
  await joinCentral(pageB, code, 'julia');
  await openTab(pageA, 'Filmes e séries');
  await openTab(pageB, 'Filmes e séries');
  await expect(listGroup(pageB, 'Só o Leo quer').locator('article.card')).toHaveCount(3);

  const dialogText = acceptNextDialog(pageA);
  await pageA.getByRole('button', { name: 'Apagar tudo' }).click();
  expect(await dialogText).toContain(
    'Apagar tudo o que está salvo neste navegador (filmes, rolês, agenda, casamento, viagens, desejos, mercado, renda e gastos)?',
  );
  await expect(pageA.getByText('Nenhum filme ou série ainda')).toBeVisible();

  await syncBoth(pageA, pageB);
  await expect(pageB.getByText('Nenhum filme ou série ainda')).toBeVisible({ timeout: 20_000 });

  // B sincroniza de novo: nada volta (os tombstones seguram).
  await syncNow(pageB);
  await expect(pageB.getByText('Nenhum filme ou série ainda')).toBeVisible({ timeout: 20_000 });
  await expect(listGroup(pageB, 'Só o Leo quer').locator('article.card')).toHaveCount(0);
});

test("Recusar 'Apagar tudo' não apaga nada", async ({ page }) => {
  await seedState(page, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] })],
  });
  await page.goto('/');

  const dialogText = dismissNextDialog(page);
  await page.getByRole('button', { name: 'Apagar tudo' }).click();
  expect(await dialogText).toContain(
    'Apagar tudo o que está salvo neste navegador (filmes, rolês, agenda, casamento, viagens, desejos, mercado, renda e gastos)?',
  );
  await openTab(page, 'Filmes e séries');
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')).toBeVisible();
});
