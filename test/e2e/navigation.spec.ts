import { test, expect } from '@playwright/test';
import { cardIn, listGroup } from './helpers/lists';
import { makeRole, makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Troca de abas preserva os dados', async ({ page }) => {
  await seedState(page, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] })],
    roles: [makeRole({ title: 'Jantar italiano', type: 'jantar', wantedBy: ['julia'] })],
  });
  await page.goto('/');

  // Abertura padrão é o Início, mesmo com dados salvos.
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Olá, Júlia & Leo' })).toBeVisible();

  await openTab(page, 'Filmes e séries');
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')).toBeVisible();

  await page.getByRole('button', { name: 'Rolês', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Rolês', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(cardIn(listGroup(page, 'Só a Júlia quer'), 'Jantar italiano')).toBeVisible();

  await page.getByRole('button', { name: 'Filmes e séries', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Filmes e séries', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')).toBeVisible();
});

test('Recarregar volta para o Início e Ver com exemplos preenche', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Rolês', exact: true }).click();
  await page.reload();
  // Recarregar sempre volta para o Início (decisão de 21/12/2026).
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Olá, Júlia & Leo' })).toBeVisible();

  await openTab(page, 'Filmes e séries');
  await page.getByRole('button', { name: 'Ver com exemplos' }).click();
  await expect(
    cardIn(listGroup(page, 'Ver juntos'), 'Exemplo: uma série que os dois querem ver'),
  ).toBeVisible();
  await expect(
    cardIn(listGroup(page, 'Só o Leo quer'), 'Exemplo: um filme só do Leo'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Rolês', exact: true }).click();
  await expect(
    cardIn(listGroup(page, 'Ir juntos'), 'Exemplo: jantar no nosso lugar favorito'),
  ).toBeVisible();
});

test('Listas vazias mostram textos de vazio', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await expect(page.getByText('Nenhum filme ou série ainda')).toBeVisible();
  await expect(page.getByText('Nada sem marcação por aqui.')).toBeVisible();
  await expect(
    page.getByText('Quando os dois marcarem o mesmo título, ele aparece aqui.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver com exemplos' })).toBeVisible();

  await page.getByRole('button', { name: 'Rolês', exact: true }).click();
  await expect(page.getByText('Nenhum rolê ainda', { exact: true })).toBeVisible();
  await expect(page.getByText('Nada sem marcação por aqui.')).toBeVisible();
  await expect(
    page.getByText('Quando os dois marcarem o mesmo rolê, ele aparece aqui.'),
  ).toBeVisible();
});
