import { test, expect } from '@playwright/test';

test('abre a home e vê "Vamos fazer juntos" e as abas', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Vamos fazer juntos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filmes e séries', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rolês' })).toBeVisible();
});
