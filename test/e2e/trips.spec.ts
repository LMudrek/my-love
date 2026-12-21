import { test, expect } from '@playwright/test';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { makeTrip, seedState } from './helpers/state';

test('Viagens: adicionar, avançar estado, editar, apagar e reflexo no Início/Agenda', async ({
  page,
}) => {
  const now = new Date();
  const tripDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-15`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Viagens', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Viagens', exact: true })).toBeVisible();
  await expect(page.getByText('Nenhuma viagem ainda')).toBeVisible();

  await page.getByLabel('Destino', { exact: true }).fill('Lisboa');
  await page.getByLabel('País (opcional)').fill('Portugal');
  await page.getByLabel('Data (opcional)').fill(tripDate);
  await page.getByLabel('Orçamento em R$ (opcional)').fill('12000');
  await page.getByRole('button', { name: 'Adicionar viagem' }).click();

  const card = page.locator('app-trip-card', { hasText: 'Lisboa' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Portugal');
  await expect(card.getByRole('button', { name: /Desejada/ })).toBeVisible();

  // Avança desejada → planejada → feita.
  await card.getByRole('button', { name: /Desejada/ }).click();
  await expect(card.getByRole('button', { name: /Planejada/ })).toBeVisible();
  await card.getByRole('button', { name: /Planejada/ }).click();
  await expect(card.getByRole('button', { name: /Feita/ })).toBeVisible();

  // Feita alimenta países visitados do Início; com data aparece na Agenda.
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await expect(page.getByText('1 país visitado')).toBeVisible();
  await expect(page.getByText('Portugal')).toBeVisible();
  await page.getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(page.locator('app-agenda-card', { hasText: 'Lisboa, Portugal' })).toBeVisible();

  // Editar e apagar com diálogo (recusar mantém, aceitar apaga).
  await page.getByRole('button', { name: 'Viagens', exact: true }).click();
  await card.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Destino', { exact: true }).fill('Porto');
  await page.getByRole('button', { name: 'Salvar viagem' }).click();
  const porto = page.locator('app-trip-card', { hasText: 'Porto' });
  await expect(porto).toBeVisible();

  const dismissText = dismissNextDialog(page);
  await porto.getByRole('button', { name: 'Apagar' }).click();
  expect(await dismissText).toContain('Apagar a viagem "Porto"?');
  await expect(porto).toBeVisible();
  const acceptText = acceptNextDialog(page);
  await porto.getByRole('button', { name: 'Apagar' }).click();
  await acceptText;
  await expect(page.locator('app-trip-card')).toHaveCount(0);
});

test('Viagens: validação de destino e orçamento negativo', async ({ page }) => {
  await seedState(page, { trips: [makeTrip({ destination: 'Foz do Iguaçu', status: 'planejada' })] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Viagens', exact: true }).click();
  await expect(page.locator('app-trip-card', { hasText: 'Foz do Iguaçu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar viagem' })).toBeDisabled();
  await expect(page.getByText('Dê o destino da viagem para salvar.')).toBeVisible();
  await page.getByLabel('Destino', { exact: true }).fill('Recife');
  await page.getByLabel('Orçamento em R$ (opcional)').fill('-100');
  await expect(page.getByRole('button', { name: 'Adicionar viagem' })).toBeDisabled();
  await expect(page.getByText('Orçamento não pode ser negativo.')).toBeVisible();
});
