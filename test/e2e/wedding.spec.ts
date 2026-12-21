import { test, expect } from '@playwright/test';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { makeAgenda, makeVendor, seedState } from './helpers/state';

test('Casamento: data padrão 19/08/2028, contagem em dias e edição da data', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Casamento', exact: true })).toBeVisible();
  await expect(page.getByText('19 de agosto de 2028')).toBeVisible();
  await expect(page.getByText(/^\d+ dias$/)).toBeVisible();

  await page.getByLabel('Data do casamento').fill('2028-09-02');
  await page.getByRole('button', { name: 'Salvar data' }).click();
  await expect(page.getByText('2 de setembro de 2028')).toBeVisible();

  // Recarregar mantém a data salva (configuração persistida).
  await page.reload();
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();
  await expect(page.getByText('2 de setembro de 2028')).toBeVisible();
});

test('Casamento: fornecedor cotando → fechado, resumo, prazo vencido e apagar', async ({
  page,
}) => {
  await seedState(page, {
    vendors: [
      makeVendor({
        name: 'Fer e André Fotografia',
        service: 'Fotografia',
        totalBRL: 16000,
        paidBRL: 4800,
        dueDate: '2020-01-10',
        status: 'fechado',
      }),
    ],
    agenda: [
      makeAgenda({ title: 'Prova do vestido', date: '2099-01-10', type: 'casamento' }),
    ],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();

  // Compromisso tipo Casamento vem da Agenda.
  await expect(page.locator('app-agenda-card', { hasText: 'Prova do vestido' })).toBeVisible();
  // Resumo só de fechados + prazo vencido.
  await expect(page.locator('.summary').getByText(/Valor total/)).toBeVisible();
  await expect(page.getByText(/R\$\s?16\.000,00/).first()).toBeVisible();
  await expect(page.getByText(/vencido/).first()).toBeVisible();

  // Novo fornecedor nasce cotando e avança pelo botão de estado.
  await page.getByLabel('Fornecedor', { exact: true }).fill('DJ Lucas Win');
  await page.getByLabel('Valor total em R$ (opcional)').fill('11970');
  await page.getByRole('button', { name: 'Adicionar fornecedor' }).click();
  const dj = page.locator('app-vendor-card', { hasText: 'DJ Lucas Win' });
  await expect(dj).toBeVisible();
  await dj.getByRole('button', { name: /Cotando/ }).click();
  await expect(dj.getByRole('button', { name: /Fechado/ })).toBeVisible();

  // Editar e apagar com diálogo (recusar mantém, aceitar apaga).
  await dj.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Já pago em R$ (opcional)').fill('5985');
  await page.getByRole('button', { name: 'Salvar fornecedor' }).click();
  await expect(dj).toContainText(/já pago/);

  const dismissText = dismissNextDialog(page);
  await dj.getByRole('button', { name: 'Apagar' }).click();
  expect(await dismissText).toContain('Apagar o fornecedor "DJ Lucas Win"?');
  await expect(dj).toBeVisible();
  const acceptText = acceptNextDialog(page);
  await dj.getByRole('button', { name: 'Apagar' }).click();
  await acceptText;
  await expect(page.locator('app-vendor-card', { hasText: 'DJ Lucas Win' })).toHaveCount(0);
});

test('Casamento: estados vazios e validação do fornecedor', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();
  await expect(page.getByText(/Cadastre na Agenda com o tipo Casamento/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar fornecedor' })).toBeDisabled();
  await expect(page.getByText('Dê o nome do fornecedor para salvar.')).toBeVisible();
  await page.getByLabel('Fornecedor', { exact: true }).fill('Buffet');
  await page.getByLabel('Valor total em R$ (opcional)').fill('-10');
  await expect(page.getByRole('button', { name: 'Adicionar fornecedor' })).toBeDisabled();
  await expect(page.getByText('Valores não podem ser negativos.')).toBeVisible();
});
