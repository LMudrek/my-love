import { test, expect } from '@playwright/test';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { makeMarket, seedState } from './helpers/state';

test('Mercado: adicionar, carrinho, concluir compra com confirmação apaga só marcados', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mercado', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mercado', exact: true })).toBeVisible();
  await expect(page.getByText('Lista de mercado vazia')).toBeVisible();
  await expect(page.getByRole('button', { name: /Concluir compra/ })).toHaveCount(0);

  await page.getByLabel('O que falta comprar?').fill('Café');
  await page.getByLabel('Quantidade (opcional)').fill('2 pacotes');
  await page.getByLabel('Corredor ou observação (opcional)').fill('corredor 3');
  await page.getByRole('button', { name: 'Adicionar item' }).click();
  await page.getByLabel('O que falta comprar?').fill('Leite');
  await page.getByRole('button', { name: 'Adicionar item' }).click();
  await page.getByLabel('O que falta comprar?').fill('Arroz');
  await page.getByRole('button', { name: 'Adicionar item' }).click();

  const cafe = page.locator('app-market-card', { hasText: 'Café' });
  await expect(cafe).toContainText('2 pacotes');
  await expect(cafe).toContainText('corredor 3');
  await cafe.getByRole('button', { name: /Para comprar/ }).click();
  await expect(cafe.getByRole('button', { name: /No carrinho/ })).toBeVisible();
  const leite = page.locator('app-market-card', { hasText: 'Leite' });
  await leite.getByRole('button', { name: /Para comprar/ }).click();

  // Card do Início conta para comprar (só o Arroz).
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  const marketCard = page.locator('.summary-grid').getByRole('button', { name: /Mercado/ });
  await expect(marketCard).toContainText('1');
  await expect(marketCard).toContainText('para comprar');
  await marketCard.click();
  await expect(page.getByRole('heading', { name: 'Mercado', exact: true })).toBeVisible();

  // Recusar a confirmação mantém tudo; aceitar apaga só o carrinho.
  const dismissText = dismissNextDialog(page);
  await page.getByRole('button', { name: /Concluir compra/ }).click();
  expect(await dismissText).toContain('Concluir a compra e apagar 2 itens do carrinho?');
  await expect(page.locator('app-market-card')).toHaveCount(3);

  const acceptText = acceptNextDialog(page);
  await page.getByRole('button', { name: /Concluir compra/ }).click();
  await acceptText;
  await expect(page.locator('app-market-card')).toHaveCount(1);
  await expect(page.locator('app-market-card', { hasText: 'Arroz' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Concluir compra/ })).toHaveCount(0);

  // Recarregar não ressuscita o que saiu da lista.
  await page.reload();
  await page.getByRole('button', { name: 'Mercado', exact: true }).click();
  await expect(page.locator('app-market-card')).toHaveCount(1);
});

test('Mercado: editar, apagar um item e validação de nome', async ({ page }) => {
  await seedState(page, { market: [makeMarket({ title: 'Pão', quantity: '1 pacote' })] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mercado', exact: true }).click();
  const card = page.locator('app-market-card', { hasText: 'Pão' });
  await expect(card).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar item' })).toBeDisabled();
  await expect(page.getByText('Dê o nome do item para salvar.')).toBeVisible();

  await card.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Quantidade (opcional)').fill('2 pacotes');
  await page.getByRole('button', { name: 'Salvar item' }).click();
  await expect(card).toContainText('2 pacotes');

  const acceptText = acceptNextDialog(page);
  await card.getByRole('button', { name: 'Apagar' }).click();
  expect(await acceptText).toContain('Apagar "Pão" da lista?');
  await expect(page.locator('app-market-card')).toHaveCount(0);
  await expect(page.getByText('Lista de mercado vazia')).toBeVisible();
});
