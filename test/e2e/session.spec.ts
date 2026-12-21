import { test, expect } from '@playwright/test';
import { createCentral } from './helpers/central';
import { cardIn, listGroup } from './helpers/lists';
import { makeTitle, seedSession, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Sessão expirada pede para entrar de novo', async ({ page }) => {
  await seedState(page, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] })],
  });
  await seedSession(page, {
    coupleId: '00000000-0000-0000-0000-000000000000',
    memberToken: 'token-invalido',
    person: 'leonardo',
    code: 'ABCDEFGH',
  });
  await page.goto('/');

  // O primeiro sync dá 401: a UI avisa e volta a oferecer criar/entrar.
  await expect(page.getByRole('alert')).toHaveText(
    'Este aparelho saiu da central. Entre de novo com o código para voltar a sincronizar; os dados locais continuam aqui.',
  );
  await expect(page.getByRole('button', { name: 'Criar nossa central' })).toBeVisible();
  await page.getByRole('button', { name: 'Já tenho um código' }).click();
  await expect(page.getByRole('button', { name: 'Entrar com código' })).toBeVisible();

  // Os dados locais continuam no aparelho.
  await openTab(page, 'Filmes e séries');
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')).toBeVisible();
});

test('Recarregar mantém a sessão', async ({ page }) => {
  await page.goto('/');

  const code = await createCentral(page, 'leonardo');
  await page.reload();

  await expect(page.locator('section.couple p.status')).toContainText(
    'Conectado à central como Leonardo',
  );
  await page.getByText('Central', { exact: true }).click();
  await expect(page.locator('section.couple')).toContainText(code);
  await expect(page.locator('footer')).toContainText('sincronizado na nossa central');
});
