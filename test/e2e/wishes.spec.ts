import { test, expect } from '@playwright/test';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { makeWish, seedState } from './helpers/state';

test('Desejos: adicionar com de quem/preço/link, avançar, editar, apagar e card no Início', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Desejos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Desejos', exact: true })).toBeVisible();
  await expect(page.getByText('Nada por aqui ainda.')).toBeVisible();

  await page.getByLabel('Desejo', { exact: true }).fill('Kindle Paperwhite');
  await page.getByLabel('De quem').selectOption('julia');
  await page.getByLabel('Preço em R$ (opcional)').fill('649.9');
  await page.getByLabel('Link (opcional)').fill('https://example.com/kindle');
  await page.getByRole('button', { name: 'Adicionar desejo' }).click();

  const card = page.locator('app-wish-card', { hasText: 'Kindle Paperwhite' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('De Júlia');
  await expect(card.getByRole('link', { name: 'Ver link' })).toHaveAttribute(
    'href',
    'https://example.com/kindle',
  );

  // Card do Início conta os quero e navega.
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  const wishesCard = page.locator('.summary-grid').getByRole('button', { name: /Desejos/ });
  await expect(wishesCard).toContainText('1');
  await expect(wishesCard).toContainText('desejos em aberto');
  await wishesCard.click();
  await expect(page.getByRole('heading', { name: 'Desejos', exact: true })).toBeVisible();

  // Avança quero → adquirido.
  await card.getByRole('button', { name: /Quero/ }).click();
  await expect(card.getByRole('button', { name: /Adquirido/ })).toBeVisible();

  // Editar e apagar com diálogo.
  await card.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('De quem').selectOption('casal');
  await page.getByRole('button', { name: 'Salvar desejo' }).click();
  await expect(card).toContainText('De Casal');

  const dismissText = dismissNextDialog(page);
  await card.getByRole('button', { name: 'Apagar' }).click();
  expect(await dismissText).toContain('Apagar o desejo "Kindle Paperwhite"?');
  await expect(card).toBeVisible();
  const acceptText = acceptNextDialog(page);
  await card.getByRole('button', { name: 'Apagar' }).click();
  await acceptText;
  await expect(page.locator('app-wish-card')).toHaveCount(0);
});

test('Desejos: validação de título, preço negativo e link inválido', async ({ page }) => {
  await seedState(page, { wishes: [makeWish({ title: 'Bicicleta', who: 'leonardo' })] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Desejos', exact: true }).click();
  await expect(page.locator('app-wish-card', { hasText: 'Bicicleta' })).toContainText(
    'De Leonardo',
  );
  await expect(page.getByRole('button', { name: 'Adicionar desejo' })).toBeDisabled();
  await expect(page.getByText('Dê o nome do desejo para salvar.')).toBeVisible();
  await page.getByLabel('Desejo', { exact: true }).fill('Livro');
  await page.getByLabel('Preço em R$ (opcional)').fill('-10');
  await expect(page.getByRole('button', { name: 'Adicionar desejo' })).toBeDisabled();
  await expect(page.getByText('Preço não pode ser negativo.')).toBeVisible();
  await page.getByLabel('Preço em R$ (opcional)').fill('50');
  await page.getByLabel('Link (opcional)').fill('javascript:alert(1)');
  await expect(page.getByRole('button', { name: 'Adicionar desejo' })).toBeDisabled();
  await expect(
    page.getByText('Link precisa começar com http:// ou https://.'),
  ).toBeVisible();
});
