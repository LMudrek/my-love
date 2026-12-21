import { test, expect } from '@playwright/test';
import { cardIn, listGroup } from './helpers/lists';
import { makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Adicionar filme manual', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await page.getByText('Adicionar manual (filme ou série)').click();
  await page.getByLabel('Título').fill('Duna 2');
  await page.getByLabel('Tipo').selectOption('filme');
  await page.getByLabel('Ano (opcional)').fill('2024');
  await page.getByLabel('Onde assistir (opcional)').fill('Netflix');
  await page.getByRole('button', { name: 'Adicionar à lista' }).click();

  const group = listGroup(page, 'Ainda sem marcação');
  const card = cardIn(group, 'Duna 2');
  await expect(card).toBeVisible();
  await expect(card.locator('p.meta')).toContainText('Filme · 2024 · Adicionado manual');
  await expect(card.getByLabel('Onde assistir')).toHaveValue('Netflix');

  // Os campos limpam depois de adicionar.
  await expect(page.getByLabel('Título')).toHaveValue('');
  await expect(page.getByLabel('Onde assistir (opcional)')).toHaveValue('');
});

test('Marcar pelos dois vai para Ver juntos', async ({ page }) => {
  await seedState(page, { titles: [makeTitle({ title: 'Duna 2', kind: 'filme' })] });
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  await cardIn(listGroup(page, 'Ainda sem marcação'), 'Duna 2')
    .getByRole('button', { name: 'Leo quer ver' })
    .click();
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')).toBeVisible();

  await cardIn(listGroup(page, 'Só o Leo quer'), 'Duna 2')
    .getByRole('button', { name: 'Júlia quer ver' })
    .click();
  const together = listGroup(page, 'Ver juntos');
  const card = cardIn(together, 'Duna 2');
  await expect(card).toBeVisible();
  await expect(card).toHaveClass(/together/);
  await expect(card.getByRole('button', { name: '✓ Leo quer' })).toBeVisible();
  await expect(card.getByRole('button', { name: '✓ Júlia quer' })).toBeVisible();
});
