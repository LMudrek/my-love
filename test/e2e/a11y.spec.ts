import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { makeRole, makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

/** Seed com todos os tipos de botão: card quero, card assistido (estrelas) e rolê. */
async function seedAll(page: Page): Promise<void> {
  await seedState(page, {
    titles: [
      makeTitle({ title: 'Duna 2', kind: 'filme', status: 'quero', wantedBy: ['leonardo'] }),
      makeTitle({
        title: 'Interestelar',
        kind: 'filme',
        status: 'assistido',
        wantedBy: ['leonardo', 'julia'],
        ratingLeonardo: 4,
      }),
    ],
    roles: [makeRole({ title: 'Jantar italiano', type: 'jantar', wantedBy: ['julia'] })],
  });
}

test('Alvos de toque com pelo menos 44 px', async ({ page }) => {
  await seedAll(page);
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  // O formulário manual fica dentro de um <details> fechado — abre para
  // medir o botão "Adicionar à lista" também.
  await page.getByText('Adicionar manual (filme ou série)').click();

  for (const tab of ['Filmes e séries', 'Rolês'] as const) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    const small = await page.evaluate(() => {
      const bad: { label: string; height: number }[] = [];
      for (const btn of document.querySelectorAll('button')) {
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (getComputedStyle(btn).visibility === 'hidden') continue;
        if (rect.height < 44) {
          bad.push({ label: btn.textContent?.trim() ?? '', height: rect.height });
        }
      }
      return bad;
    });
    expect(small, `botões menores que 44 px na aba ${tab}`).toEqual([]);
  }
});

test('Campos com rótulo associado', async ({ page }) => {
  await seedAll(page);
  await page.goto('/');

  for (const tab of ['Filmes e séries', 'Rolês'] as const) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    const unlabeled = await page.evaluate(() => {
      const bad: { tag: string; name: string }[] = [];
      for (const el of document.querySelectorAll('input, select')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const hasLabel =
          el.closest('label') !== null ||
          el.getAttribute('aria-label') !== null ||
          ((el as HTMLInputElement).labels?.length ?? 0) > 0;
        if (!hasLabel) {
          bad.push({
            tag: el.tagName,
            name: el.getAttribute('name') ?? el.getAttribute('aria-label') ?? '',
          });
        }
      }
      return bad;
    });
    expect(unlabeled, `campos sem rótulo na aba ${tab}`).toEqual([]);
  }
});

test('Foco visível ao navegar por teclado', async ({ page }) => {
  await seedAll(page);
  await page.goto('/');

  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    const outline = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        tag: el.tagName,
        label: el.textContent?.trim().slice(0, 30) ?? '',
        style: cs.outlineStyle,
        width: cs.outlineWidth,
      };
    });
    expect(outline, `Tab ${i + 1}: nenhum elemento focado`).not.toBeNull();
    expect(outline!.style, `Tab ${i + 1} (${outline!.tag} ${outline!.label}): sem outline`).not.toBe(
      'none',
    );
    expect(
      parseFloat(outline!.width),
      `Tab ${i + 1} (${outline!.tag} ${outline!.label}): outline-width 0`,
    ).toBeGreaterThan(0);
  }
});
