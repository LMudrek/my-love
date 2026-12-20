// Diálogos nativos confirm() (AD-013). O Playwright auto-descarta um
// dialog sem listener — por isso o listener tem que ser registrado ANTES
// do clique que abre o diálogo. As funções devolvem o texto do diálogo.
import type { Page } from '@playwright/test';

/** Aceita o próximo confirm() e devolve o texto dele. */
export function acceptNextDialog(page: Page): Promise<string> {
  return new Promise((resolve) => {
    page.once('dialog', async (dialog) => {
      const message = dialog.message();
      await dialog.accept();
      resolve(message);
    });
  });
}

/** Recusa o próximo confirm() e devolve o texto dele. */
export function dismissNextDialog(page: Page): Promise<string> {
  return new Promise((resolve) => {
    page.once('dialog', async (dialog) => {
      const message = dialog.message();
      await dialog.dismiss();
      resolve(message);
    });
  });
}
