// Diálogo de confirmação próprio (T19, substitui o confirm() nativo).
// As funções registram a espera ANTES do clique que abre o diálogo e
// devolvem o texto dele — mesmo contrato dos helpers antigos, para os
// cenários continuarem afirmando a mensagem exata.
import type { Page } from '@playwright/test';

/** Aceita o próximo diálogo de confirmação e devolve o texto dele. */
export async function acceptNextDialog(page: Page): Promise<string> {
  const dialog = page.getByRole('alertdialog');
  await dialog.waitFor({ state: 'visible' });
  const message = await dialog.innerText();
  await dialog.getByRole('button', { name: 'Confirmar' }).click();
  await dialog.waitFor({ state: 'hidden' });
  return message;
}

/** Recusa o próximo diálogo de confirmação e devolve o texto dele. */
export async function dismissNextDialog(page: Page): Promise<string> {
  const dialog = page.getByRole('alertdialog');
  await dialog.waitFor({ state: 'visible' });
  const message = await dialog.innerText();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await dialog.waitFor({ state: 'hidden' });
  return message;
}
