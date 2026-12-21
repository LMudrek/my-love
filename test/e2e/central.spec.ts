import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, syncNow, twoContexts } from './helpers/central';
import { cardIn, listGroup } from './helpers/lists';
import { makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Criar central e ver o código na tela', async ({ page }) => {
  await page.goto('/');

  const code = await createCentral(page, 'leonardo');
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  await expect(page.locator('section.couple p.status')).toContainText(`código ${code}`);
});

test('Código em minúsculas normaliza e entra', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await pageA.goto('/');
  await pageB.goto('/');

  const code = await createCentral(pageA, 'leonardo');
  await pageB.getByLabel('Júlia', { exact: true }).check();
  await pageB.getByRole('button', { name: 'Já tenho um código' }).click();
  await pageB.getByLabel('Código de convite').fill(code.toLowerCase());
  await pageB.getByRole('button', { name: 'Entrar com código' }).click();
  await expect(pageB.locator('section.couple p.status')).toContainText('Conectado à central');
});

test('Marcar num contexto aparece no outro depois do sync', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await seedState(pageA, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] })],
  });
  await pageA.goto('/');
  await pageB.goto('/');

  const code = await createCentral(pageA, 'leonardo');
  await joinCentral(pageB, code, 'julia');
  await openTab(pageA, 'Filmes e séries');
  await openTab(pageB, 'Filmes e séries');

  // B recebeu o título no join.
  await expect(cardIn(listGroup(pageB, 'Só o Leo quer'), 'Duna 2')).toBeVisible();

  // Júlia marca no aparelho dela; B empurra a marca e A puxa depois.
  await cardIn(listGroup(pageB, 'Só o Leo quer'), 'Duna 2')
    .getByRole('button', { name: 'Júlia quer ver' })
    .click();
  await expect(cardIn(listGroup(pageB, 'Ver juntos'), 'Duna 2')).toBeVisible();
  await syncNow(pageB);
  await syncNow(pageA);

  await expect(cardIn(listGroup(pageA, 'Ver juntos'), 'Duna 2')).toBeVisible({
    timeout: 20_000,
  });
});
