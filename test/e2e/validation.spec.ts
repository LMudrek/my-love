import { test, expect } from '@playwright/test';
import { openTab } from './helpers/navigation';

test('Botões de formulário desabilitados sem os campos', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  // Busca vazia.
  await expect(page.getByRole('button', { name: 'Buscar' })).toBeDisabled();

  // Título manual vazio: botão desabilitado + motivo visível (T19).
  await page.getByText('Adicionar manual (filme ou série)').click();
  await expect(page.getByRole('button', { name: 'Adicionar à lista' })).toBeDisabled();
  await expect(page.getByText('Dê um título para adicionar à lista.')).toBeVisible();

  // Código com menos de 6 caracteres: botão desabilitado + motivo visível.
  await page.getByRole('button', { name: 'Já tenho um código' }).click();
  await page.getByLabel('Código de convite').fill('AB');
  await expect(page.getByRole('button', { name: 'Entrar com código' })).toBeDisabled();
  await expect(page.getByText(/São 8 letras ou números/)).toBeVisible();

  // Rolê sem título: botão desabilitado + motivo visível (T19).
  await page.getByRole('button', { name: 'Rolês', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Adicionar rolê' })).toBeDisabled();
  await expect(page.getByText('Dê um nome ao rolê para adicionar.')).toBeVisible();

  // Os motivos são dicas, não alertas: nenhum role=alert na tela.
  await expect(page.getByRole('alert')).toHaveCount(0);
});
