import { test, expect } from '@playwright/test';

const modules = [
  ['Filmes e séries', 'Guardem o que cada um quer ver', 'Nenhum filme ou série ainda'],
  ['Rolês', 'Transformem ideias de passeio', 'Nenhum rolê ainda'],
  ['Agenda', 'Veja os compromissos dos dois', 'Nenhum compromisso neste mês'],
  ['Casamento', 'Acompanhem a contagem', 'Nenhum fornecedor cadastrado'],
  ['Viagens', 'Guardem destinos desejados', 'Nenhuma viagem ainda'],
  ['Desejos', 'Reúnam o que cada um quer', 'Nenhum desejo ainda'],
  ['Mercado', 'Uma lista só para saber', 'Lista de mercado vazia'],
  ['Renda', 'Registrem a renda de cada mês', 'Nenhuma renda registrada'],
  ['Gastos', 'Anotem os gastos do casal', 'Nenhum gasto anotado'],
] as const;

test('Cada módulo explica para que serve e ensina a primeira ação', async ({ page }) => {
  await page.goto('/');
  for (const [tab, purpose, empty] of modules) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    await expect(page.getByText(new RegExp(purpose))).toBeVisible();
    await expect(page.getByText(empty, { exact: true })).toBeVisible();
    await expect(page.getByText(/Próximo passo:/)).toHaveCount(0);
  }
});

test('Estado vazio leva ao campo e salvar confirma em linguagem do casal', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Rolês', exact: true }).click();
  await page.getByRole('button', { name: 'Criar primeiro rolê' }).click();
  await expect(page.getByLabel('O que vamos fazer?')).toBeFocused();
  await page.getByLabel('O que vamos fazer?').fill('Piquenique no parque');
  await page.getByRole('button', { name: 'Adicionar rolê' }).click();
  await expect(
    page.getByText('Rolê “Piquenique no parque” adicionado. Marquem quem quer ir.'),
  ).toBeVisible();
});

test('Acessibilidade básica em todas as abas: alvos e rótulos', async ({ page }) => {
  await page.goto('/');
  for (const [tab] of modules) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    const problems = await page.evaluate(() => {
      const bad: string[] = [];
      for (const btn of document.querySelectorAll('button')) {
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.height < 44) bad.push(`botão baixo: ${btn.textContent?.trim()}`);
      }
      for (const el of document.querySelectorAll('input, select, textarea')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const labeled =
          el.closest('label') !== null ||
          el.getAttribute('aria-label') !== null ||
          ((el as HTMLInputElement).labels?.length ?? 0) > 0;
        if (!labeled) bad.push(`campo sem rótulo: ${el.getAttribute('name')}`);
      }
      return bad;
    });
    expect(problems, `problemas em ${tab}`).toEqual([]);
  }
});
