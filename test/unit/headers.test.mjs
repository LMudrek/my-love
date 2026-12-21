import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const headers = readFileSync(join(root, 'public', '_headers'), 'utf8');

const EXPECTED_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  'font-src https://fonts.gstatic.com; connect-src \'self\' ' +
  'https://central-do-casal-api.leoonardomudrek.workers.dev https://api.tvmaze.com ' +
  'https://api.themoviedb.org https://image.tmdb.org; img-src \'self\' https:; ' +
  "frame-ancestors 'none'; object-src 'none'; base-uri 'self'";

function headerValue(name) {
  const line = headers
    .split('\n')
    .find((l) => l.trim().toLowerCase().startsWith(`${name.toLowerCase()}:`));
  assert.ok(line, `header ${name} ausente em public/_headers`);
  return line.split(':').slice(1).join(':').trim();
}

test('public/_headers aplica os headers a todas as rotas (/*)', () => {
  assert.ok(
    headers.split('\n').some((l) => l.trim() === '/*'),
    'public/_headers deve começar com a rota /*',
  );
});

test('Content-Security-Policy cobre todos os recursos que o app carrega', () => {
  const csp = headerValue('Content-Security-Policy');
  for (const directive of EXPECTED_CSP.split(';').map((d) => d.trim()).filter(Boolean)) {
    assert.ok(
      csp.split(';').map((d) => d.trim()).includes(directive),
      `diretiva CSP ausente ou diferente: ${directive}`,
    );
  }
});

test('CSP: script-src só permite o próprio domínio (sem inline, sem CDN)', () => {
  const csp = headerValue('Content-Security-Policy');
  assert.match(csp, /(^|;\s*)script-src 'self'(;|$)/);
  const scriptSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src'));
  assert.doesNotMatch(scriptSrc, /'unsafe-inline'|'unsafe-eval'/);
});

test('CSP: style-src permite Google Fonts e os <style> de componente do Angular', () => {
  // Angular injeta os estilos de componente (styles: [...]) como <style>
  // em runtime; sem 'unsafe-inline' em style-src o navegador bloqueia
  // TODOS eles e a interface perde o layout (incidente 20/12/2026).
  // script-src segue estrito, sem inline.
  const csp = headerValue('Content-Security-Policy');
  assert.match(csp, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
});

test('CSP: font-src permite as fontes do Google Fonts', () => {
  const csp = headerValue('Content-Security-Policy');
  assert.match(csp, /font-src https:\/\/fonts\.gstatic\.com/);
});

test('CSP: connect-src permite Worker, TVMaze e TMDB', () => {
  const csp = headerValue('Content-Security-Policy');
  for (const origin of [
    'https://central-do-casal-api.leoonardomudrek.workers.dev',
    'https://api.tvmaze.com',
    'https://api.themoviedb.org',
    'https://image.tmdb.org',
  ]) {
    assert.ok(csp.includes(origin), `connect-src sem ${origin}`);
  }
});

test('CSP: img-src permite pôsteres do TMDB e frame-ancestors/object-src bloqueiam embed', () => {
  const csp = headerValue('Content-Security-Policy');
  assert.match(csp, /img-src 'self' https:/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
});

test('X-Content-Type-Options: nosniff', () => {
  assert.equal(headerValue('X-Content-Type-Options'), 'nosniff');
});

test('Referrer-Policy: no-referrer', () => {
  assert.equal(headerValue('Referrer-Policy'), 'no-referrer');
});
