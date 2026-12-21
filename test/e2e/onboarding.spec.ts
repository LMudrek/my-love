import { test, expect } from '@playwright/test';
import { createCentral } from './helpers/central';

test('Primeiro acesso guia, permite pular e rever depois', async ({ page }) => {
  await page.goto('/');

  // Guia aparece sobre a abertura padrão no Início.
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Um lugar só para vocês dois' })).toBeVisible();
  await expect(page.getByText('Digam quem está neste aparelho.')).toBeVisible();
  await expect(page.getByText('Criem a central ou entrem com um código.')).toBeVisible();
  await expect(page.getByText('Façam a primeira marcação juntos.')).toBeVisible();

  await page.getByRole('button', { name: 'Pular guia' }).click();
  await expect(page.getByRole('heading', { name: 'Um lugar só para vocês dois' })).toBeHidden();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Um lugar só para vocês dois' })).toBeHidden();
  await page.getByRole('button', { name: 'Rever guia' }).click();
  await expect(page.getByRole('heading', { name: 'Um lugar só para vocês dois' })).toBeVisible();
});

test('Criar central mostra convite e primeiro passo; sessão existente não é interrompida', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const code = await createCentral(page, 'leonardo');

  await expect(page.getByRole('heading', { name: 'Central pronta' })).toBeVisible();
  // Escopo na central: o Início também oferece a mesma primeira ação.
  await expect(
    page.locator('section.couple').getByRole('button', { name: 'Escolher um filme' }),
  ).toBeVisible();
  await expect(
    page.locator('section.couple').getByRole('button', { name: 'Criar um rolê' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Copiar código de convite' }).click();
  await expect(page.getByText(`Código ${code} copiado.`)).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  // Com sessão existente, recarregar abre no Início sem interromper.
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Olá, Júlia & Leo' })).toBeVisible();
  await expect(page.locator('section.couple p.status').first()).toContainText(
    'Conectado à central como Leonardo',
  );
  const compactBox = await page.locator('section.couple').boundingBox();
  expect(compactBox?.height ?? 999).toBeLessThanOrEqual(96);
  await page.getByText('Central', { exact: true }).click();
  await expect(page.locator('section.couple')).toContainText(code);
  await expect(page.getByRole('heading', { name: 'Um lugar só para vocês dois' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Central pronta' })).toBeHidden();
});

test('Navegação agrupa as dez seções e indica onde a pessoa está', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Seções da central' });
  await expect(nav.getByText('Juntos', { exact: true })).toBeVisible();
  await expect(nav.getByText('Vida a dois', { exact: true })).toBeVisible();
  await expect(nav.getByText('Dinheiro', { exact: true })).toBeVisible();
  await expect(nav.getByRole('button')).toHaveCount(10);
  await expect(nav.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await nav.getByRole('button', { name: 'Gastos' }).click();
  await expect(nav.getByRole('button', { name: 'Gastos' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Gastos', exact: true })).toBeVisible();
});

test('Início vazio leva à primeira ação', async ({ page }) => {
  await page.goto('/');
  // Já abre no Início: a primeira ação está a um toque, sem navegar antes.
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Comecem por uma escolha simples' })).toBeVisible();
  await page.getByRole('button', { name: 'Adicionar compromisso' }).click();
  await expect(page.getByRole('button', { name: 'Agenda', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});
