import { test, expect } from '@playwright/test';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { seedState } from './helpers/state';

test('Renda: adicionar mês, salvar o mesmo mês atualiza (não duplica), editar e apagar', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Renda', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Renda', exact: true })).toBeVisible();
  await expect(page.getByText('Nenhuma renda registrada')).toBeVisible();

  await page.getByLabel('Mês', { exact: true }).fill('2026-12');
  await page.getByLabel('Renda da Júlia em R$ (opcional)').fill('5000');
  await page.getByLabel('Renda do Leonardo em R$ (opcional)').fill('7000');
  await page.getByLabel('Guardado juntos em R$ (opcional)').fill('2000');
  await page.getByRole('button', { name: 'Adicionar renda' }).click();

  const card = page.locator('app-income-card', { hasText: 'dezembro de 2026' });
  await expect(card).toBeVisible();
  await expect(card).toContainText(/Renda da Júlia/);
  await expect(card).toContainText(/Guardado juntos/);

  // Mesmo mês de novo: avisa e atualiza o mesmo registro.
  await page.getByLabel('Mês', { exact: true }).fill('2026-12');
  await expect(
    page.getByText(/Já existe renda de dezembro de 2026 — salvar atualiza esse registro\./),
  ).toBeVisible();
  await page.getByLabel('Renda da Júlia em R$ (opcional)').fill('5500');
  await page.getByRole('button', { name: 'Adicionar renda' }).click();
  await expect(page.locator('app-income-card')).toHaveCount(1);
  await expect(card).toContainText(/5\.500,00/);

  // Editar pelo card e apagar com diálogo.
  await card.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Guardado juntos em R$ (opcional)').fill('2500');
  await page.getByRole('button', { name: 'Salvar renda' }).click();
  await expect(card).toContainText(/2\.500,00/);

  const dismissText = dismissNextDialog(page);
  await card.getByRole('button', { name: 'Apagar' }).click();
  expect(await dismissText).toContain('Apagar a renda de dezembro de 2026?');
  await expect(card).toBeVisible();
  const acceptText = acceptNextDialog(page);
  await card.getByRole('button', { name: 'Apagar' }).click();
  await acceptText;
  await expect(page.locator('app-income-card')).toHaveCount(0);
});

test('Renda: validação de mês e valores negativos', async ({ page }) => {
  await seedState(page, {
    incomes: [
      {
        id: 'renda-2026-11',
        month: '2026-11',
        incomeJuliaBRL: 5000,
        incomeLeonardoBRL: null,
        savedTogetherBRL: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Renda', exact: true }).click();
  await expect(page.locator('app-income-card', { hasText: 'novembro de 2026' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar renda' })).toBeDisabled();
  await expect(page.getByText('Escolha o mês da renda para salvar.')).toBeVisible();
  await page.getByLabel('Mês', { exact: true }).fill('2026-12');
  await page.getByLabel('Renda da Júlia em R$ (opcional)').fill('-100');
  await expect(page.getByRole('button', { name: 'Adicionar renda' })).toBeDisabled();
  await expect(page.getByText('Valores da renda não podem ser negativos.')).toBeVisible();
});
