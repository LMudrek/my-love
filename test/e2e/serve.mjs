// Servidor estático embutido para os testes E2E (AD-004).
// Serve o build de produção (dist/central-do-casal/browser) na porta 4200 (origem localhost:4200, liberada no CORS do Worker),
// mais perto do Cloudflare Pages do que `ng serve`. Node puro, sem nova
// dependência. Se o build não existir, sai com mensagem clara em vez de
// servir uma página vazia.
//
// PARIDADE COM PRODUÇÃO (incidente 20/12/2026): os headers de segurança
// vêm do próprio public/_headers — o mesmo arquivo que o Cloudflare Pages
// aplica. Sem isso o E2E roda sem CSP e não pega bloqueio de estilo que
// só existe em produção (foi assim que o layout quebrou com E2E verde).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLocalWorker } from '../support/local-worker.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'central-do-casal', 'browser');
const HOST = 'localhost';
const PORT = 4200;

// Lê os headers da rota /* do public/_headers (formato do Cloudflare
// Pages: linha de rota, depois "  Nome: valor" indentado).
function loadProductionHeaders() {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', '_headers');
  const headers = {};
  let inAllRoutes = false;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      inAllRoutes = line.trim() === '/*';
      continue;
    }
    if (!inAllRoutes) continue;
    const idx = line.indexOf(':');
    if (idx > 0) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  if (!headers['Content-Security-Policy']) {
    console.error(`E2E: Content-Security-Policy não encontrada em ${file}; paridade com produção quebrada.`);
    process.exit(1);
  }
  return headers;
}

const SECURITY_HEADERS = loadProductionHeaders();

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error(
    `E2E: build de produção não encontrado em ${ROOT}.\nRode \`npm run build\` antes de \`npm run test:e2e\`.`,
  );
  process.exit(1);
}

// Worker REAL local (fase CI sem consumir produção): handler +
// migrações reais, D1 falso em memória, banco novo a cada run do
// E2E. O front de teste (build:e2e) aponta workerUrl para esta
// origem e /api/* + /mcp são proxiados para o Worker local —
// same-origin, CSP de produção intacto (connect-src 'self'),
// zero request a produção e zero quota Cloudflare.
const localWorker = await startLocalWorker();
console.log(`E2E: Worker local em ${localWorker.url} (proxy /api/* e /mcp)`);

async function proxyToLocalWorker(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const headers = { ...req.headers };
  delete headers.host;
  delete headers['content-length'];
  const upstream = await fetch(`${localWorker.url}${req.url}`, {
    method: req.method,
    headers,
    body: body.length > 0 && req.method !== 'GET' && req.method !== 'HEAD' ? body : undefined,
    redirect: 'manual',
  });
  const responseBody = Buffer.from(await upstream.arrayBuffer());
  res.writeHead(upstream.status, Object.fromEntries(upstream.headers.entries()));
  res.end(responseBody);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  if (url.pathname.startsWith('/api/') || url.pathname === '/mcp') {
    proxyToLocalWorker(req, res).catch((err) => {
      console.error(`E2E: proxy para Worker local falhou: ${err}`);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'worker local indisponível' }));
    });
    return;
  }
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  // Sem rotas no app: qualquer caminho sem extensão cai no index.html.
  if (!path.extname(pathname)) pathname = '/index.html';
  const file = path.normalize(path.join(ROOT, pathname));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, SECURITY_HEADERS);
      res.end();
      return;
    }
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
    });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`E2E: servindo ${ROOT} em http://${HOST}:${PORT}`);
});
