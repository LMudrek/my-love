import { test, expect } from '@playwright/test';

// Regressão do incidente de 20/12/2026: em produção o CSP bloqueava os
// <style> de componente do Angular e a interface ficava sem layout, mas o
// E2E passava porque serve.mjs não enviava os headers do public/_headers.
// Agora serve.mjs lê o _headers (paridade com o Cloudflare Pages) e este
// teste assertiva o efeito visual: estilos computados de componente
// aplicados e nenhuma violação de CSP no console.
test('layout de componente aplicado sob o CSP de produção, sem violações', async ({ page }) => {
  const cspErrors: string[] = [];
  page.on('console', (msg) => {
    if (/content security policy|refused to apply/i.test(msg.text())) {
      cspErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    if (/content security policy/i.test(err.message)) cspErrors.push(err.message);
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Vamos fazer juntos' })).toBeVisible();

  const styles = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const hero = document.querySelector('.hero')!;
    const people = document.querySelector('.people')!;
    const tab = document.querySelector('.tabs button')!;
    const mainCs = getComputedStyle(main);
    return {
      mainMaxWidth: mainCs.maxWidth,
      mainMarginLeft: parseFloat(mainCs.marginLeft),
      heroTextAlign: getComputedStyle(hero).textAlign,
      peopleDisplay: getComputedStyle(people).display,
      peopleGap: getComputedStyle(people).gap,
      tabBorderRadius: getComputedStyle(tab).borderRadius,
      tabMinHeight: getComputedStyle(tab).minHeight,
    };
  });

  // Container centralizado (main { max-width: 640px; margin: 0 auto }).
  expect(styles.mainMaxWidth).toBe('640px');
  expect(styles.mainMarginLeft).toBeGreaterThan(0);
  // Hero centralizado e pessoas lado a lado com respiro.
  expect(styles.heroTextAlign).toBe('center');
  expect(styles.peopleDisplay).toBe('flex');
  expect(styles.peopleGap).toBe('16px');
  // Aba é pílula estilizada, não botão nativo cru.
  expect(styles.tabBorderRadius).toBe('999px');
  expect(styles.tabMinHeight).toBe('48px');

  expect(cspErrors, `violações de CSP no console: ${cspErrors.join(' | ')}`).toEqual([]);
});
