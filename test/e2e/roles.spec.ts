import { test, expect } from '@playwright/test';
import { cardIn, listGroup } from './helpers/lists';
import { makeRole, seedState } from './helpers/state';

test('Criar rolê completo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Rolês', exact: true }).click();

  await page.getByLabel('O que vamos fazer?').fill('Jantar italiano');
  await page.getByLabel('Tipo').selectOption('jantar');
  await page.getByLabel('Lugar (opcional)').fill('Centro');
  await page.getByLabel('Custo em R$ (opcional)').fill('120');
  await page.getByLabel('Data (opcional)').fill('2026-12-20');
  await page.getByRole('button', { name: 'Adicionar rolê' }).click();

  const card = cardIn(listGroup(page, 'Ainda sem marcação'), 'Jantar italiano');
  await expect(card).toBeVisible();
  // Custo via CurrencyPipe BRL com LOCALE_ID pt-BR: "R$ 120,00".
  await expect(card.getByText(/R\$\s120,00/)).toBeVisible();
  await expect(card.locator('p.meta')).toContainText('jantar · Centro');
  await expect(card.locator('p.meta')).toContainText('2026-12-20');

  // Os campos limpam depois de adicionar.
  await expect(page.getByLabel('O que vamos fazer?')).toHaveValue('');

  // Concluir: muda o status para "Já fomos" e o rolê vai para a seção.
  await card.getByLabel('Status').selectOption('feito');
  await expect(cardIn(listGroup(page, 'Já fomos'), 'Jantar italiano')).toBeVisible();
});

test('Marcar rolê pelos dois vai para Ir juntos', async ({ page }) => {
  await seedState(page, { roles: [makeRole({ title: 'Jantar italiano', type: 'jantar' })] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Rolês', exact: true }).click();

  await cardIn(listGroup(page, 'Ainda sem marcação'), 'Jantar italiano')
    .getByRole('button', { name: 'Leo quer ir' })
    .click();
  await expect(cardIn(listGroup(page, 'Só o Leo quer'), 'Jantar italiano')).toBeVisible();

  await cardIn(listGroup(page, 'Só o Leo quer'), 'Jantar italiano')
    .getByRole('button', { name: 'Júlia quer ir' })
    .click();
  const card = cardIn(listGroup(page, 'Ir juntos'), 'Jantar italiano');
  await expect(card).toBeVisible();
  await expect(card).toHaveClass(/together/);
  await expect(card.getByRole('button', { name: '✓ Leo quer' })).toBeVisible();
  await expect(card.getByRole('button', { name: '✓ Júlia quer' })).toBeVisible();
});
