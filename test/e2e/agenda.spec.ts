import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, syncBoth, twoContexts } from './helpers/central';
import { acceptNextDialog } from './helpers/dialogs';
import { makeAgenda, seedState } from './helpers/state';

test('Agenda: calendário, criar, editar e apagar compromisso', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();
  await expect(page.getByText('Nenhum compromisso neste mês')).toBeVisible();

  // Validação: sem nome/data não salva, com o motivo visível.
  await expect(page.getByRole('button', { name: 'Adicionar compromisso' })).toBeDisabled();
  await expect(
    page.getByText('Dê um nome e uma data ao compromisso para salvar.'),
  ).toBeVisible();

  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-15`;
  await page.getByLabel('Compromisso', { exact: true }).fill('Dentista');
  await page.getByLabel('Data', { exact: true }).fill(date);
  await page.getByLabel('Hora (opcional)').fill('10:00');
  await page.getByRole('button', { name: 'Adicionar compromisso' }).click();

  const card = page.locator('app-agenda-card', { hasText: 'Dentista' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('10:00');
  await expect(card).toContainText('Compromisso');

  // Editar reusa o formulário.
  await card.getByRole('button', { name: 'Editar' }).click();
  await expect(page.getByLabel('Compromisso', { exact: true })).toHaveValue('Dentista');
  await page.getByLabel('Compromisso', { exact: true }).fill('Dentista (remarcado)');
  await page.getByRole('button', { name: 'Salvar compromisso' }).click();
  await expect(
    page.locator('app-agenda-card', { hasText: 'Dentista (remarcado)' }),
  ).toBeVisible();

  // Apagar pede confirmação no diálogo próprio.
  const dialogText = acceptNextDialog(page);
  await page
    .locator('app-agenda-card', { hasText: 'Dentista (remarcado)' })
    .getByRole('button', { name: 'Apagar' })
    .click();
  expect(await dialogText).toContain('Apagar o compromisso "Dentista (remarcado)"?');
  await expect(page.getByText('Nenhum compromisso neste mês')).toBeVisible();
});

test('Agenda: aniversário aparece todo ano e navegação de mês funciona', async ({ page }) => {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 10);
  const birthday = `1995-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-10`;
  await seedState(page, {
    agenda: [makeAgenda({ title: 'Aniversário da Júlia', date: birthday, type: 'aniversario' })],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Agenda', exact: true }).click();
  // Mês atual: ainda não é o mês do aniversário.
  await expect(page.getByText('Nenhum compromisso neste mês')).toBeVisible();
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  const card = page.locator('app-agenda-card', { hasText: 'Aniversário da Júlia' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Aniversário');
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.getByText('Nenhum compromisso neste mês')).toBeVisible();
});

test('Agenda sincroniza entre dois aparelhos', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await pageA.goto('/');
  await pageB.goto('/');
  const code = await createCentral(pageA, 'leonardo');
  await joinCentral(pageB, code, 'julia');

  await pageA.getByRole('button', { name: 'Agenda', exact: true }).click();
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-20`;
  await pageA.getByLabel('Compromisso', { exact: true }).fill('Jantar com os pais');
  await pageA.getByLabel('Data', { exact: true }).fill(date);
  await pageA.getByRole('button', { name: 'Adicionar compromisso' }).click();
  await expect(pageA.locator('app-agenda-card', { hasText: 'Jantar com os pais' })).toBeVisible();

  await syncBoth(pageA, pageB);
  await pageB.getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(pageB.locator('app-agenda-card', { hasText: 'Jantar com os pais' })).toBeVisible();
});
