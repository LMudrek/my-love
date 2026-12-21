import { test, expect } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { contrastRatio, requiredRatio } from './helpers/contrast';
import { makeRole, makeTitle, seedState } from './helpers/state';

interface SampledStyle {
  fg: string;
  bg: string;
  fontSize: number;
  fontWeight: number;
}

/**
 * Cor de texto e fundo EFETIVOS de um elemento: o fundo é composto
 * subindo os ancestrais até um fundo opaco; a cor do texto é misturada
 * com o fundo pela cadeia de opacidade (ex.: o `footer p` tem opacity 0,7).
 */
async function sampleStyle(locator: Locator): Promise<SampledStyle> {
  return locator.evaluate((el) => {
    const parse = (css: string) => {
      const m = css.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(',').map((s) => parseFloat(s));
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const over = (
      f: { r: number; g: number; b: number; a: number },
      b: { r: number; g: number; b: number; a: number },
    ) => {
      const a = f.a + b.a * (1 - f.a);
      if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (f.r * f.a + b.r * b.a * (1 - f.a)) / a,
        g: (f.g * f.a + b.g * b.a * (1 - f.a)) / a,
        b: (f.b * f.a + b.b * b.a * (1 - f.a)) / a,
        a,
      };
    };
    const toCss = (c: { r: number; g: number; b: number }) =>
      `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;

    const chain: Element[] = [];
    let node: Element | null = el;
    while (node) {
      chain.push(node);
      node = node.parentElement;
    }
    // Fundo: compõe do ancestral mais externo para dentro.
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = chain.length - 1; i >= 0; i--) {
      const c = parse(getComputedStyle(chain[i]).backgroundColor);
      if (c && c.a > 0) bg = over(c, bg);
    }
    // Texto: cor misturada com o fundo pela cadeia de opacidade.
    let opacity = 1;
    for (const n of chain) opacity *= parseFloat(getComputedStyle(n).opacity || '1');
    const fgRaw = parse(getComputedStyle(el).color) ?? { r: 0, g: 0, b: 0, a: 1 };
    const fg = over({ ...fgRaw, a: fgRaw.a * opacity }, bg);
    const cs = getComputedStyle(el);
    return {
      fg: toCss(fg),
      bg: toCss(bg),
      fontSize: parseFloat(cs.fontSize),
      fontWeight: parseInt(cs.fontWeight, 10) || 400,
    };
  });
}

interface Sample {
  name: string;
  locator: Locator;
}

interface Result extends Sample, SampledStyle {
  ratio: number;
  required: number;
  pass: boolean;
}

async function measure(samples: Sample[]): Promise<Result[]> {
  const results: Result[] = [];
  for (const s of samples) {
    const style = await sampleStyle(s.locator);
    const ratio = contrastRatio(style.fg, style.bg);
    const required = requiredRatio(style.fontSize, style.fontWeight);
    results.push({ ...s, ...style, ratio, required, pass: ratio >= required });
  }
  return results;
}

test('Contraste mínimo do texto', async ({ page }) => {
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
  await page.goto('/');

  // Habilita os botões .primary (desabilitados com os campos vazios).
  await page.getByText('Adicionar manual (filme ou série)').click();
  await page.getByLabel('Título').fill('X');

  const titlesTab: Sample[] = [
    { name: 'título da página (h1)', locator: page.locator('header.hero h1') },
    { name: 'pessoa Júlia no cabeçalho', locator: page.locator('.person.julia') },
    { name: 'pessoa Leonardo no cabeçalho', locator: page.locator('.person.leo') },
    { name: 'aba inativa', locator: page.locator('.tabs button:not(.active)').first() },
    { name: 'aba ativa', locator: page.locator('.tabs button.active') },
    { name: 'rodapé (texto 12 px, opacidade 0,7)', locator: page.locator('footer p') },
    { name: 'link Exportar meus dados', locator: page.locator('footer button.link').first() },
    { name: 'título de grupo (h3)', locator: page.locator('.list-group h3').first() },
    { name: 'texto de vazio', locator: page.locator('.empty').first() },
    { name: 'botão Júlia quer ver', locator: page.locator('.want.julia').first() },
    { name: 'botão Leo quer ver', locator: page.locator('.want.leo').first() },
    { name: 'rótulo Nota da Júlia', locator: page.getByText('Nota da Júlia', { exact: true }) },
    { name: 'rótulo Nota do Leo', locator: page.getByText('Nota do Leo', { exact: true }) },
    { name: 'meta do card', locator: page.locator('article.card .meta').first() },
    { name: 'dica da busca', locator: page.locator('.hint') },
    { name: 'botão Adicionar à lista', locator: page.locator('details.manual .primary') },
  ];
  const results = await measure(titlesTab);

  await page.getByRole('button', { name: 'Rolês' }).click();
  await page.getByLabel('O que vamos fazer?').fill('X');
  const rolesTab: Sample[] = [
    { name: 'título de grupo (h3, rolês)', locator: page.locator('.list-group h3').first() },
    { name: 'botão Júlia quer ir', locator: page.locator('.want.julia').first() },
    { name: 'botão Adicionar rolê', locator: page.locator('form.form .primary') },
    { name: 'texto de vazio (rolês)', locator: page.locator('.empty').first() },
  ];
  results.push(...(await measure(rolesTab)));

  const failures = results.filter((r) => !r.pass);
  // Falhas conhecidas e documentadas, por NOME da amostra (não por cor:
  // casar qualquer fg/bg dourado engoliria um novo texto dourado com
  // falha). O dourado #A9852F fica em ~3,06:1 sobre creme/branco — abaixo
  // dos 4,5:1 do texto normal — e o texto do rodapé (12 px com opacidade
  // 0,7) fica em ~2,8:1. A correção de cor é decisão do Leonardo, não do
  // teste (T17).
  const KNOWN_FAILURE_NAMES = new Set([
    'pessoa Júlia no cabeçalho',
    'aba inativa',
    'aba ativa',
    'link Exportar meus dados',
    'título de grupo (h3)',
    'título de grupo (h3, rolês)',
    'botão Júlia quer ver',
    'botão Júlia quer ir',
    'rótulo Nota da Júlia',
    'botão Adicionar à lista',
    'botão Adicionar rolê',
    'rodapé (texto 12 px, opacidade 0,7)',
  ]);
  const known = failures.filter((r) => KNOWN_FAILURE_NAMES.has(r.name));
  const unexpected = failures.filter((r) => !known.includes(r));
  expect(unexpected, 'falhas de contraste inesperadas').toEqual([]);
  if (known.length > 0) {
    test.fail(
      true,
      `contraste abaixo do mínimo, documentado como bug: ${known
        .map((k) => `${k.name}: ${k.ratio.toFixed(2)}:1 (mín. ${k.required}:1)`)
        .join('; ')}`,
    );
    expect(known, 'falhas de contraste conhecidas (dourado/rodapé)').toEqual([]);
  }
});
