import { test, expect } from '@playwright/test';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { makeAgenda, makeVendor, seedState } from './helpers/state';

test('Casamento: data padrão 19/08/2028, contagem em dias e edição da data', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Casamento', exact: true })).toBeVisible();
  await expect(page.getByText('19 de agosto de 2028')).toBeVisible();
  await expect(page.getByText(/^\d+ dias$/)).toBeVisible();

  await page.getByRole('button', { name: 'Configurar casamento' }).click();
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
  await expect(page.locator('.panel')).toContainText(/fechado/);
  await expect(page.getByText(/R\$\s?16\.000,00/).first()).toBeVisible();
  await expect(page.getByText(/vencido/).first()).toBeVisible();

  // Novo fornecedor nasce cotando e avança pelo botão de estado.
  await page.getByRole('button', { name: 'Adicionar fornecedor' }).click();
  await page.getByLabel('Fornecedor', { exact: true }).fill('DJ Lucas Win');
  await page.getByLabel('Valor total em R$ (opcional)').fill('11970');
  await page.getByRole('button', { name: 'Adicionar fornecedor' }).click();
  const dj = page.locator('app-vendor-card', { hasText: 'DJ Lucas Win' });
  await expect(dj).toBeVisible();
  await dj.getByRole('button', { name: /Mais detalhes/ }).click();
  await dj.getByRole('button', { name: /Cotando/ }).click();
  await expect(dj.getByRole('button', { name: /Fechado/ })).toBeVisible();

  // Editar e apagar com diálogo (recusar mantém, aceitar apaga).
  await dj.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Já pago em R$ (opcional)').fill('5985');
  await page.getByRole('button', { name: 'Salvar fornecedor' }).click();
  await expect(dj).toContainText(/pago R\$/);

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
  await page.getByRole('button', { name: 'Adicionar fornecedor' }).click();
  await expect(page.getByRole('button', { name: 'Adicionar fornecedor' })).toBeDisabled();
  await expect(page.getByText('Dê o nome do fornecedor para salvar.')).toBeVisible();
  await page.getByLabel('Fornecedor', { exact: true }).fill('Buffet');
  await page.getByLabel('Valor total em R$ (opcional)').fill('-10');
  await expect(page.getByRole('button', { name: 'Adicionar fornecedor' })).toBeDisabled();
  await expect(page.getByText('Valores não podem ser negativos.')).toBeVisible();
});

test('Casamento: quem pagou quanto — divisão editável, resumo e selo', async ({ page }) => {
  await seedState(page, {
    vendors: [
      makeVendor({
        name: 'Fer e André Fotografia',
        service: 'Fotografia',
        totalBRL: 16000,
        paidBRL: 4800,
        paidByLeonardoBRL: 2400,
        paidByJuliaBRL: 2400,
        status: 'fechado',
      }),
      makeVendor({
        name: 'GC Wedding',
        service: 'Filmagem',
        totalBRL: 13000,
        paidBRL: 6500,
        paidByLeonardoBRL: 6500,
        paidByJuliaBRL: 0,
        status: 'fechado',
      }),
    ],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();

  // Resumo por pessoa com barra rotulada (não só cor).
  const paidBy = page.locator('.paid-by-summary');
  await expect(paidBy).toContainText(/Leonardo/);
  await expect(paidBy).toContainText(/8\.900,00/);
  await expect(paidBy).toContainText(/Júlia/);
  await expect(paidBy).toContainText(/2\.400,00/);
  await expect(paidBy.locator('.paid-bar')).toHaveAttribute('aria-label', /Leonardo pagou/);

  // Selos nos cards: dividido e só Leonardo.
  const foto = page.locator('app-vendor-card', { hasText: 'Fer e André Fotografia' });
  await expect(foto.locator('.paid-by')).toContainText(/Léo/);
  await expect(foto.locator('.paid-by')).toContainText(/Ju/);
  const gc = page.locator('app-vendor-card', { hasText: 'GC Wedding' });
  await expect(gc.locator('.paid-by')).toContainText('pago pelo Leonardo');

  // Editar a divisão pelo formulário atualiza resumo e selo.
  await gc.getByRole('button', { name: /Mais detalhes/ }).click();
  await gc.getByRole('button', { name: 'Editar' }).click();
  await expect(page.getByLabel('Pago pelo Leonardo (R$) (opcional)')).toHaveValue('6500');
  await page.getByLabel('Pago pelo Leonardo (R$) (opcional)').fill('4000');
  await page.getByLabel('Pago pela Júlia (R$) (opcional)').fill('2500');
  await page.getByRole('button', { name: 'Salvar fornecedor' }).click();
  await expect(gc.locator('.paid-by')).toContainText(/4\.000,00/);
  await expect(paidBy).toContainText(/6\.400,00/);
  await expect(paidBy).toContainText(/4\.900,00/);

  // Soma da divisão maior que o já pago bloqueia salvar com o motivo.
  await foto.getByRole('button', { name: /Mais detalhes/ }).click();
  await foto.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Pago pelo Leonardo (R$) (opcional)').fill('4000');
  await expect(page.getByRole('button', { name: 'Salvar fornecedor' })).toBeDisabled();
  await expect(
    page.getByText(/A soma do que cada um pagou não pode passar do já pago/),
  ).toBeVisible();
});

test('Casamento: sem divisão registrada, resumo é honesto e sem selo', async ({ page }) => {
  await seedState(page, {
    vendors: [
      makeVendor({ name: 'Buffet', totalBRL: 20000, paidBRL: 5000, status: 'fechado' }),
    ],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();
  await expect(page.locator('.paid-by-summary')).toContainText(/Ainda não registraram quem pagou/);
  await expect(page.locator('app-vendor-card .paid-by')).toHaveCount(0);
});

test('Casamento: estimativa x realidade e edição da estimativa', async ({ page }) => {
  await seedState(page, {
    wedding: [
      {
        id: 'casamento-data',
        date: '2028-08-19',
        estimatedTotalBRL: 246655,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
    vendors: [
      makeVendor({
        name: 'Fer e André Fotografia',
        totalBRL: 16000,
        paidBRL: 4800,
        estimatedBRL: 13500,
        status: 'fechado',
      }),
      makeVendor({
        name: 'Cinco Elementos',
        totalBRL: 28000,
        paidBRL: 5600,
        estimatedBRL: 28000,
        status: 'fechado',
      }),
    ],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();

  const estimate = page.locator('.panel');
  await expect(estimate).toContainText(/246\.655,00/);
  await expect(estimate).toContainText(/44\.000,00/);
  await expect(estimate.locator('.ring')).toContainText(/18%/);
  await expect(estimate).toContainText(/ainda falta fechar/);
  await expect(estimate).toContainText(/205\.155,00/);

  // Card: acima do estimado e dentro do estimado.
  const foto = page.locator('app-vendor-card', { hasText: 'Fer e André Fotografia' });
  await expect(foto).toContainText(/\+19% do estimado/);
  const local = page.locator('app-vendor-card', { hasText: 'Cinco Elementos' });
  await expect(local).toContainText('dentro do estimado');

  // Editar a estimativa do fornecedor e a estimativa total.
  await foto.getByRole('button', { name: /Mais detalhes/ }).click();
  await foto.getByRole('button', { name: 'Editar' }).click();
  await expect(page.getByLabel('Quanto tínhamos estimado (R$) (opcional)')).toHaveValue('13500');
  await page.getByLabel('Quanto tínhamos estimado (R$) (opcional)').fill('16000');
  await page.getByRole('button', { name: 'Salvar fornecedor' }).click();
  await expect(foto).toContainText('dentro do estimado');

  await page.getByRole('button', { name: 'Configurar casamento' }).click();
  await page.getByLabel('Estimativa de tudo (R$)').fill('250000');
  await page.getByRole('button', { name: 'Salvar estimativa' }).click();
  await expect(estimate).toContainText(/250\.000,00/);
});
