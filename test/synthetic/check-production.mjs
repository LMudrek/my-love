// Usuário sintético pós-deploy (incidente 20/12/2026).
//
// HTTP 200 + /api/health não enxergam layout quebrado: o CSP de produção
// bloqueava os <style> de componente do Angular e a home subiu sem CSS de
// componente com todos os checks verdes. Este script abre a home de
// PRODUÇÃO num Chromium real e assertiva o que um usuário vê: página
// carrega, sem violações de CSP, estilos de componente aplicados
// (computed styles), elementos-chave visíveis. Salva screenshot sempre.
//
// Só leitura: não cria central, não dispara sync — não consome o budget
// de rate limit do Worker.
//
// O Cloudflare Pages publica de forma assíncrona após o push na main,
// então a checagem repete por alguns minutos até a nova versão responder
// (ou desistir e falhar alto). Variáveis:
//   SYNTHETIC_URL          alvo (padrão: produção)
//   SYNTHETIC_ATTEMPTS     tentativas (padrão: 10)
//   SYNTHETIC_INTERVAL_MS  intervalo entre tentativas (padrão: 30000)
//   SYNTHETIC_OUT_DIR      pasta do screenshot (padrão: synthetic-results)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const URL_ALVO = process.env.SYNTHETIC_URL ?? 'https://my-love-4kk.pages.dev/';
const ATTEMPTS = Number(process.env.SYNTHETIC_ATTEMPTS ?? 10);
const INTERVAL_MS = Number(process.env.SYNTHETIC_INTERVAL_MS ?? 30_000);
const OUT_DIR = process.env.SYNTHETIC_OUT_DIR ?? 'synthetic-results';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const API_URL =
  process.env.SYNTHETIC_API_URL ?? 'https://central-do-casal-api.leoonardomudrek.workers.dev';

async function checkOnce(browser, attempt) {
  const problems = [];
  // Preflight CORS da revogação (lote corretivo do Judge): o front
  // revoga token MCP com DELETE /api/mcp-tokens/:id do browser, então
  // o Access-Control-Allow-Methods de produção precisa listar DELETE
  // — sem ele o browser bloqueia a revogação antes de sair. Só
  // leitura (OPTIONS), não consome rate limit de escrita.
  try {
    const preflight = await fetch(`${API_URL}/api/mcp-tokens/sintetico`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://my-love-4kk.pages.dev',
        'Access-Control-Request-Method': 'DELETE',
        'User-Agent': 'central-do-casal-synthetic/1.0',
      },
    });
    const methods = preflight.headers.get('access-control-allow-methods') ?? '';
    if (!methods.split(',').map((m) => m.trim()).includes('DELETE')) {
      problems.push(
        `preflight CORS sem DELETE em Access-Control-Allow-Methods (veio "${methods}"); revogação pelo browser quebraria`,
      );
    }
  } catch (err) {
    problems.push(`preflight CORS da API falhou: ${err.message}`);
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const cspErrors = [];
  page.on('console', (msg) => {
    if (/content security policy|refused to apply/i.test(msg.text())) cspErrors.push(msg.text());
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));

  try {
    const response = await page.goto(URL_ALVO, { waitUntil: 'load', timeout: 30_000 });
    if (!response || response.status() !== 200) {
      problems.push(`HTTP ${response?.status() ?? 'sem resposta'} em ${URL_ALVO}`);
    }
    const csp = response?.headers()['content-security-policy'] ?? '';
    if (!csp) problems.push('resposta sem header Content-Security-Policy');

    await page
      .getByRole('heading', { name: 'Vamos fazer juntos' })
      .waitFor({ state: 'visible', timeout: 15_000 })
      .catch(() => problems.push('heading "Vamos fazer juntos" não ficou visível'));
    for (const label of ['Juntos', 'Vida a dois', 'Dinheiro']) {
      const visible = await page.locator('nav.tabs').getByText(label, { exact: true }).isVisible().catch(() => false);
      if (!visible) problems.push(`grupo de navegação "${label}" não visível`);
    }
    // Abertura padrão é o Início (decisão de 21/12/2026): aba atual
    // marcada e saudação do dashboard visível antes de qualquer clique.
    const inicioAtual = await page
      .getByRole('button', { name: 'Início', exact: true })
      .getAttribute('aria-current')
      .catch(() => null);
    if (inicioAtual !== 'page')
      problems.push(`abertura não é o Início (aria-current=${inicioAtual})`);
    const saudacaoVisible = await page
      .getByRole('heading', { name: 'Olá, Júlia & Leo', exact: true })
      .isVisible()
      .catch(() => false);
    if (!saudacaoVisible) problems.push('saudação do Início não visível na abertura');
    const guideVisible = await page
      .getByRole('heading', { name: 'Um lugar só para vocês dois' })
      .isVisible()
      .catch(() => false);
    if (!guideVisible) problems.push('guia de primeiro acesso não visível para usuário novo');
    for (const name of ['Início', 'Filmes e séries', 'Rolês', 'Agenda', 'Casamento', 'Viagens', 'Desejos', 'Mercado', 'Renda', 'Gastos']) {
      const visible = await page
        .getByRole('button', { name, exact: true })
        .isVisible()
        .catch(() => false);
      if (!visible) problems.push(`botão "${name}" não visível`);
    }

    const styles = await page
      .evaluate(() => {
        const main = document.querySelector('main');
        const hero = document.querySelector('.hero');
        const people = document.querySelector('.people');
        const tab = document.querySelector('.tabs button');
        if (!main || !hero || !people || !tab) return null;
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
      })
      .catch(() => null);

    if (!styles) {
      problems.push('elementos de layout (main/.hero/.people/.tabs) ausentes no DOM');
    } else {
      if (styles.mainMaxWidth !== '640px')
        problems.push(`main max-width=${styles.mainMaxWidth} (esperado 640px; estilo de componente não aplicado?)`);
      if (!(styles.mainMarginLeft > 0))
        problems.push(`main margin-left=${styles.mainMarginLeft} (container não centralizado)`);
      if (styles.heroTextAlign !== 'center')
        problems.push(`.hero text-align=${styles.heroTextAlign} (esperado center)`);
      if (styles.peopleDisplay !== 'flex' || styles.peopleGap !== '16px')
        problems.push(`.people display=${styles.peopleDisplay} gap=${styles.peopleGap} (esperado flex/16px)`);
      if (styles.tabBorderRadius !== '999px' || styles.tabMinHeight !== '48px')
        problems.push(
          `.tabs button border-radius=${styles.tabBorderRadius} min-height=${styles.tabMinHeight} (esperado 999px/48px; botão nativo cru?)`,
        );
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(OUT_DIR, 'home.png') });
    await page.screenshot({ path: path.join(OUT_DIR, 'onboarding.png'), fullPage: true });
    console.log(`[sintético] tentativa ${attempt}: screenshot em ${OUT_DIR}/home.png`);
    // Telas novas (F3): navega pelas abas (só leitura) e fotografa cada
    // uma — layout quebrado numa aba nova também reprova o sintético.
    for (const [tab, heading, file] of [
      ['Início', 'Olá, Júlia & Leo', 'inicio.png'],
      ['Rolês', 'Rolês', 'roles.png'],
      ['Agenda', 'Agenda', 'agenda.png'],
      ['Casamento', 'Casamento', 'casamento.png'],
      ['Viagens', 'Viagens', 'viagens.png'],
      ['Desejos', 'Desejos', 'desejos.png'],
      ['Mercado', 'Mercado', 'mercado.png'],
      ['Renda', 'Renda', 'renda.png'],
      ['Gastos', 'Gastos', 'gastos.png'],
    ]) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      // Espera a aba renderizar: isVisible() imediato corre com o
      // Angular e reprovava produção boa (F3 PR-B).
      const visible = await page
        .getByRole('heading', { name: heading, exact: true })
        .waitFor({ state: 'visible', timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      if (!visible) problems.push(`aba "${tab}": heading não visível após navegar`);
      await page.screenshot({ path: path.join(OUT_DIR, file) });
    }
    if (cspErrors.length) problems.push(`violações de CSP nas abas: ${cspErrors.join(' | ')}`);

    // Viewport mobile (F6): o casal usa no celular — layout/CSP também
    // precisam valer em 390px. Só leitura, mesmas assertivas de heading.
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      mobile.on('console', (msg) => {
        if (/content security policy|refused to apply/i.test(msg.text()))
          problems.push(`mobile: violação de CSP: ${msg.text()}`);
      });
      mobile.on('pageerror', (err) => problems.push(`mobile: pageerror: ${err.message}`));
      await mobile.goto(URL_ALVO, { waitUntil: 'load', timeout: 30_000 });
      await mobile
        .getByRole('heading', { name: 'Vamos fazer juntos' })
        .waitFor({ state: 'visible', timeout: 15_000 })
        .catch(() => problems.push('mobile: heading "Vamos fazer juntos" não ficou visível'));
      const mobileGuide = await mobile
        .getByRole('heading', { name: 'Um lugar só para vocês dois' })
        .isVisible()
        .catch(() => false);
      if (!mobileGuide) problems.push('mobile: guia de primeiro acesso não visível');
      await mobile.screenshot({ path: path.join(OUT_DIR, 'onboarding-mobile.png'), fullPage: true });
      // Mobile também abre no Início, sem clique.
      const mobileInicioAtual = await mobile
        .getByRole('button', { name: 'Início', exact: true })
        .getAttribute('aria-current')
        .catch(() => null);
      if (mobileInicioAtual !== 'page')
        problems.push(`mobile: abertura não é o Início (aria-current=${mobileInicioAtual})`);
      const inicioOk = await mobile
        .getByRole('heading', { name: 'Olá, Júlia & Leo', exact: true })
        .waitFor({ state: 'visible', timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      if (!inicioOk) problems.push('mobile: aba "Início": heading não visível na abertura');
      await mobile.screenshot({ path: path.join(OUT_DIR, 'inicio-mobile.png') });
      await mobile.getByRole('button', { name: 'Filmes e séries', exact: true }).click();
      await mobile.screenshot({ path: path.join(OUT_DIR, 'filmes-mobile.png') });
    } finally {
      await mobile.close().catch(() => {});
    }
  } catch (err) {
    problems.push(`exceção: ${err.message}`);
  } finally {
    await page.close().catch(() => {});
  }
  return problems;
}

const browser = await chromium.launch();
let lastProblems = [];
try {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    lastProblems = await checkOnce(browser, attempt);
    if (lastProblems.length === 0) {
      console.log(`[sintético] OK: ${URL_ALVO} íntegra (layout + CSP) na tentativa ${attempt}.`);
      process.exit(0);
    }
    console.log(`[sintético] tentativa ${attempt}/${ATTEMPTS} falhou:\n - ${lastProblems.join('\n - ')}`);
    if (attempt < ATTEMPTS) await sleep(INTERVAL_MS);
  }
} finally {
  await browser.close().catch(() => {});
}

console.error(
  [
    '',
    '::error::Usuário sintético REPROVOU a produção. A home publicada está quebrada para o usuário.',
    `Alvo: ${URL_ALVO}`,
    'Problemas:',
    ...lastProblems.map((p) => ` - ${p}`),
    'Screenshot da home no artefato synthetic-home deste run.',
    '',
    'Rollback manual (não há rollback automático seguro com os tokens atuais:',
    'o token de CI da Cloudflare só tem Workers+D1, sem Pages):',
    ' 1. Cloudflare Dashboard → Workers & Pages → my-love → Deployments →',
    '    deployment anterior bom → Rollback; ou',
    ' 2. Reverter o commit na main via PR de revert (o Pages republica sozinho)',
    '    e acompanhar este workflow ficar verde.',
  ].join('\n'),
);
process.exit(1);
