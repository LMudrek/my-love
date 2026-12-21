// Abertura do app é sempre o Início (decisão de 21/12/2026, ADR-008
// revista): specs de módulo navegam explicitamente para a sua aba.
import type { Page } from '@playwright/test';

export async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
}
