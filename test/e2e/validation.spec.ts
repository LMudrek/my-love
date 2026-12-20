import { test, expect } from '@playwright/test';

test('Botões de formulário desabilitados sem os campos', async ({ page }) => {
  await page.goto('/');

  // Busca vazia.
  await expect(page.getByRole('button', { name: 'Buscar' })).toBeDisabled();

  // Título manual vazio.
  await page.getByText('Adicionar manual (filme ou série)').click();
  await expect(page.getByRole('button', { name: 'Adicionar à lista' })).toBeDisabled();

  // Código com menos de 6 caracteres.
  await page.getByLabel('Código de convite').fill('AB');
  await expect(page.getByRole('button', { name: 'Entrar com código' })).toBeDisabled();

  // Rolê sem título.
  await page.getByRole('button', { name: 'Rolês' }).click();
  await expect(page.getByRole('button', { name: 'Adicionar rolê' })).toBeDisabled();

  // Nenhuma mensagem de erro em nenhum caso — a validação é silêncio.
  await expect(page.getByRole('alert')).toHaveCount(0);
});
