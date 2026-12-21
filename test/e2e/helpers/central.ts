// Helpers da central e do sync entre dois contextos de navegador (AD-006,
// AD-007, AD-012). Cada contexto tem storage isolado — é assim que o E2E
// simula o 2º aparelho. O sync entre contextos usa o botão
// "Sincronizar agora" (determinístico); só 1 cenário espera o polling.
import { expect } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import type { PersonId } from './state';

const CODE_RE = /([A-HJ-NP-Z2-9]{8})/;

/** Cria a central pela UI e devolve o código lido da tela. */
export async function createCentral(
  page: Page,
  person: PersonId = 'leonardo',
): Promise<string> {
  await page.getByLabel(person === 'julia' ? 'Júlia' : 'Leonardo', { exact: true }).check();
  await page.getByRole('button', { name: 'Criar nossa central' }).click();
  await expect(page.getByRole('heading', { name: 'Central pronta' })).toBeVisible();
  const status = page.locator('section.couple p.status');
  await expect(status).toContainText('Conectado à central');
  const text = (await status.textContent()) ?? '';
  const match = text.match(CODE_RE);
  if (!match) throw new Error(`não consegui ler o código da central em: ${text}`);
  return match[1];
}

/**
 * Entra na central com o código pela UI. Se o contexto tiver dados locais,
 * o app pede confirmação (diálogo próprio, T19) — registre acceptNextDialog/dismissNextDialog
 * ANTES de chamar, ou o diálogo é auto-descartado e o join não acontece.
 */
export async function joinCentral(
  page: Page,
  code: string,
  person: PersonId = 'julia',
): Promise<void> {
  await page.getByLabel(person === 'julia' ? 'Júlia' : 'Leonardo', { exact: true }).check();
  await page.getByRole('button', { name: 'Já tenho um código' }).click();
  await page.getByLabel('Código de convite').fill(code);
  await page.getByRole('button', { name: 'Entrar com código' }).click();
  await expect(page.getByRole('heading', { name: 'Central pronta' })).toBeVisible();
  await expect(page.locator('section.couple p.status')).toContainText('Conectado à central');
}

/** Dois contextos com storages isolados (simula 2 aparelhos). */
export async function twoContexts(browser: Browser): Promise<{
  ctxA: BrowserContext;
  ctxB: BrowserContext;
  pageA: Page;
  pageB: Page;
}> {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  return { ctxA, ctxB, pageA, pageB };
}

/** Sincroniza um contexto e espera o pull+push terminarem de verdade.
 * O rodapé sozinho não prova nada: ele já diz "sincronizado" em idle,
 * então a asserção antiga passava antes do sync acontecer e o outro
 * contexto lia o estado velho (corrida do 1º/2º run do CI). */
export async function syncNow(page: Page): Promise<void> {
  const isSync = (method: string) => (res: { url(): string; request(): { method(): string } }) =>
    res.url().includes('/api/sync') && res.request().method() === method;
  const pulled = page.waitForResponse(isSync('GET'), { timeout: 15_000 });
  // O PUT pode não sair (dedup quando nada mudou) — timeout curto e segue.
  const pushed = page
    .waitForResponse(isSync('PUT'), { timeout: 4_000 })
    .catch(() => null);
  const syncButton = page.getByRole('button', { name: 'Sincronizar agora' });
  if (!(await syncButton.isVisible())) {
    await page.getByText('Central', { exact: true }).click();
  }
  await syncButton.click();
  await pulled;
  await pushed;
  await expect(page.locator('footer')).toContainText('sincronizado na nossa central');
}

/** Clica em "Sincronizar agora" nos dois e espera o rodapé honesto. */
export async function syncBoth(pageA: Page, pageB: Page): Promise<void> {
  await syncNow(pageA);
  await syncNow(pageB);
}
