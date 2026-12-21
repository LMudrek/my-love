import { test, expect } from '@playwright/test';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { seedState } from './helpers/state';

test('Gastos: adicionar com data padrão hoje e de quem, editar e apagar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Gastos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Gastos', exact: true })).toBeVisible();
  await expect(page.getByText('Nada por aqui ainda.')).toBeVisible();

  // Data nasce hoje.
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await expect(page.getByLabel('Data', { exact: true })).toHaveValue(today);

  await page.getByLabel('Descrição', { exact: true }).fill('Mercado do mês');
  await page.getByLabel('Valor em R$').fill('350.5');
  await page.getByLabel('De quem').selectOption('casal');
  await page.getByRole('button', { name: 'Adicionar gasto' }).click();

  const card = page.locator('app-expense-card', { hasText: 'Mercado do mês' });
  await expect(card).toBeVisible();
  await expect(card).toContainText(/350,50/);
  await expect(card).toContainText('Casal');

  await card.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Valor em R$').fill('400');
  await page.getByLabel('De quem').selectOption('julia');
  await page.getByRole('button', { name: 'Salvar gasto' }).click();
  await expect(card).toContainText(/400,00/);
  await expect(card).toContainText('Júlia');

  const dismissText = dismissNextDialog(page);
  await card.getByRole('button', { name: 'Apagar' }).click();
  expect(await dismissText).toContain('Apagar o gasto "Mercado do mês"?');
  await expect(card).toBeVisible();
  const acceptText = acceptNextDialog(page);
  await card.getByRole('button', { name: 'Apagar' }).click();
  await acceptText;
  await expect(page.locator('app-expense-card')).toHaveCount(0);
});

test('Gastos: validação de descrição e valor maior que zero', async ({ page }) => {
  await seedState(page, {
    expenses: [
      {
        id: 'gasto-1',
        title: 'Cinema',
        amountBRL: 112.8,
        date: '2026-12-20',
        who: 'leonardo',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Gastos', exact: true }).click();
  await expect(page.locator('app-expense-card', { hasText: 'Cinema' })).toContainText('Leonardo');
  await expect(page.getByRole('button', { name: 'Adicionar gasto' })).toBeDisabled();
  await expect(page.getByText('Descreva o gasto para salvar.')).toBeVisible();
  await page.getByLabel('Descrição', { exact: true }).fill('Jantar');
  await page.getByLabel('Valor em R$').fill('0');
  await expect(page.getByRole('button', { name: 'Adicionar gasto' })).toBeDisabled();
  await expect(page.getByText('Valor do gasto precisa ser maior que zero.')).toBeVisible();
  await page.getByLabel('Valor em R$').fill('-20');
  await expect(page.getByRole('button', { name: 'Adicionar gasto' })).toBeDisabled();
});
