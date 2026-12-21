import { test, expect, Page } from '@playwright/test';
import {
  makeAgenda,
  makeMarket,
  makeRole,
  makeTitle,
  makeTrip,
  makeVendor,
  makeWish,
  seedState,
} from './helpers/state';

/**
 * Layout transversal (feedback 21/12/2026: "botão sobrescrevendo o
 * outro"): em todas as abas, desktop e mobile, sem overflow horizontal
 * da página, nenhum par de botões visíveis sobreposto e alvos ≥44px.
 * Exceções por desenho: skip-link (fora da tela até o foco) e diálogo
 * modal (sobreposição intencional) — fora do escopo desta checagem,
 * que roda sem diálogo aberto.
 */

const TABS = [
  'Início',
  'Filmes e séries',
  'Rolês',
  'Agenda',
  'Casamento',
  'Viagens',
  'Desejos',
  'Mercado',
  'Renda',
  'Gastos',
] as const;

async function seedRich(page: Page): Promise<void> {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  await seedState(page, {
    titles: [
      makeTitle({
        title: 'Um filme com um título bem comprido para estressar o card',
        wantedBy: ['leonardo', 'julia'],
        ratingLeonardo: 5,
        ratingJulia: 4,
      }),
    ],
    roles: [makeRole({ title: 'Jantar naquele lugar novo do centro', wantedBy: ['leonardo'] })],
    agenda: [makeAgenda({ title: 'Compromisso dos dois', date: today, type: 'casamento' })],
    wedding: [
      { id: 'casamento-data', date: '2028-08-19', estimatedTotalBRL: 246655, createdAt: now, updatedAt: now },
    ],
    vendors: [
      makeVendor({
        name: 'Fer e André Fotografia',
        service: 'Fotografia',
        contact: 'contato@exemplo.com.br',
        totalBRL: 16000,
        paidBRL: 4800,
        paidByLeonardoBRL: 2400,
        paidByJuliaBRL: 2400,
        estimatedBRL: 13500,
        dueDate: '2028-07-19',
        notes: 'Observação longa que só aparece ao expandir o card do fornecedor.',
        status: 'fechado',
      }),
      makeVendor({
        name: 'Cinco Elementos',
        service: 'Local da recepção',
        totalBRL: 28000,
        paidBRL: 5600,
        paidByLeonardoBRL: 5600,
        paidByJuliaBRL: 0,
        estimatedBRL: 28000,
        status: 'fechado',
      }),
    ],
    trips: [makeTrip({ destination: 'Praia do Rosa', country: 'Brasil', budgetBRL: 4000 })],
    wishes: [makeWish({ title: 'Uma bicicleta para os dois passearem', priceBRL: 2500 })],
    market: [makeMarket({ title: 'Café em grãos', quantity: '1 kg' })],
    incomes: [
      {
        id: 'renda-1',
        month: today.slice(0, 7),
        incomeJuliaBRL: 8000,
        incomeLeonardoBRL: 12000,
        savedTogetherBRL: 3000,
        createdAt: now,
        updatedAt: now,
      },
    ],
    expenses: [
      {
        id: 'gasto-1',
        title: 'Mercado da semana',
        amountBRL: 450,
        date: today,
        who: 'casal',
        createdAt: now,
        updatedAt: now,
      },
    ],
  });
}

async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      problems.push(
        `overflow horizontal: ${document.documentElement.scrollWidth} > ${window.innerWidth}`,
      );
    }
    const controls = [...document.querySelectorAll<HTMLElement>('button, summary')].filter(
      (el) => {
        if (el.classList.contains('skip-link')) return false;
        const rect = el.getBoundingClientRect();
        // checkVisibility exclui conteúdo de <details> fechado, que o
        // Chromium ainda mede com caixa sobre o conteúdo seguinte.
        const visible =
          typeof el.checkVisibility === 'function'
            ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
            : getComputedStyle(el).visibility !== 'hidden';
        return rect.width > 0 && rect.height > 0 && visible;
      },
    );
    for (const el of controls) {
      const rect = el.getBoundingClientRect();
      if (rect.height < 44) {
        problems.push(`alvo baixo (${Math.round(rect.height)}px): ${el.textContent?.trim().slice(0, 40)}`);
      }
    }
    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i];
        const b = controls[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const overlapX = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const overlapY = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (overlapX > 2 && overlapY > 2) {
          problems.push(
            `sobrepostos: "${a.textContent?.trim().slice(0, 30)}" x "${b.textContent?.trim().slice(0, 30)}"`,
          );
        }
      }
    }
    return problems;
  });
}

for (const viewport of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`Layout das 10 abas sem sobreposição (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await seedRich(page);
    await page.goto('/');
    for (const tab of TABS) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      await expect(
        page.getByRole('button', { name: tab, exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      const problems = await layoutProblems(page);
      expect(problems, `problemas de layout em ${tab} (${viewport.name})`).toEqual([]);
    }
  });
}

test('Casamento: card enxuto, detalhes só ao expandir e engrenagem de configuração', async ({
  page,
}) => {
  await seedRich(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Casamento', exact: true }).click();

  // Painel visual: anel, alinhamento e quem pagou sem parede de texto.
  const panel = page.locator('.panel');
  await expect(panel.locator('.ring')).toBeVisible();
  await expect(panel).toContainText(/acima do estimado/);
  await expect(panel.locator('.paid-bar')).toHaveAttribute('aria-label', /Leonardo pagou/);

  // Configuração atrás da engrenagem: inputs fora da vista principal.
  await expect(page.getByLabel('Estimativa de tudo (R$)')).toHaveCount(0);
  await expect(page.getByLabel('Data do casamento')).toHaveCount(0);
  await page.getByRole('button', { name: 'Configurar casamento' }).click();
  await expect(page.getByLabel('Estimativa de tudo (R$)')).toBeVisible();
  await expect(page.getByLabel('Data do casamento')).toBeVisible();
  await page.getByRole('button', { name: 'Configurar casamento' }).click();
  await expect(page.getByLabel('Estimativa de tudo (R$)')).toHaveCount(0);

  // Card: observação e ações escondidas até expandir.
  const foto = page.locator('app-vendor-card', { hasText: 'Fer e André Fotografia' });
  await expect(foto).toContainText(/\+19% do estimado/);
  await expect(foto.getByText(/Observação longa/)).toHaveCount(0);
  await expect(foto.getByRole('button', { name: 'Editar' })).toHaveCount(0);
  const toggle = foto.getByRole('button', { name: /Mais detalhes/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(foto.getByRole('button', { name: /Menos detalhes/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(foto.getByText(/Observação longa/)).toBeVisible();
  await expect(foto.getByRole('button', { name: 'Editar' })).toBeVisible();
});
