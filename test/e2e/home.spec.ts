import { test, expect } from '@playwright/test';
import { makeAgenda, makeRole, makeTitle, seedState } from './helpers/state';

test('Início: saudação, resumos navegáveis e próximos compromissos', async ({ page }) => {
  const now = new Date();
  const inFiveDays = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5);
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await seedState(page, {
    titles: [
      makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo', 'julia'] }),
      makeTitle({ title: 'Série em andamento', kind: 'serie', status: 'assistindo' }),
    ],
    roles: [makeRole({ title: 'Jantar italiano', type: 'jantar' })],
    agenda: [makeAgenda({ title: 'Dentista', date: iso(inFiveDays), time: '10:00' })],
  });
  await page.goto('/');

  // Abertura padrão: Início, sem precisar clicar na aba.
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Olá, Júlia & Leo' })).toBeVisible();
  await expect(page.getByText('Por onde vocês já passaram')).toBeVisible();
  await expect(page.getByText(/Nenhum país visitado ainda/)).toBeVisible();

  // Resumo da Agenda: 1 nas próximas 3 semanas; clicar navega.
  const agendaCard = page.locator('.summary-grid').getByRole('button', { name: /Agenda/ });
  await expect(agendaCard).toContainText('nas próximas 3 semanas');
  await expect(page.locator('app-agenda-card', { hasText: 'Dentista' })).toBeVisible();
  await agendaCard.click();
  await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();

  // Casamento: contagem em dias a partir da data padrão.
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  const weddingCard = page.locator('.summary-grid').getByRole('button', { name: /Casamento/ });
  await expect(weddingCard).toContainText(/\d+ dias/);
  await expect(weddingCard).toContainText('19 de agosto de 2028');
  await weddingCard.click();
  await expect(page.getByRole('heading', { name: 'Casamento', exact: true })).toBeVisible();

  // Para ver juntos: ver juntos (1) + assistindo (1) = 2.
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  const togetherCard = page.locator('.summary-grid').getByRole('button', { name: /Para ver juntos/ });
  await expect(togetherCard).toContainText('2');
  await togetherCard.click();
  await expect(page.getByRole('button', { name: 'Filmes e séries', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('Início vazio: zeros e estados vazios sem quebrar', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Olá, Júlia & Leo' })).toBeVisible();
  await expect(page.getByText('Próximos compromissos')).toBeVisible();
  await expect(page.getByText('Nenhum compromisso próximo')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar compromisso' })).toBeVisible();
  const rolesCard = page.locator('.summary-grid').getByRole('button', { name: /Rolês/ });
  await expect(rolesCard).toContainText('0');
  await rolesCard.click();
  await expect(page.getByRole('heading', { name: 'Rolês', exact: true })).toBeVisible();
});
