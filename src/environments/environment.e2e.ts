// Environment do E2E Playwright (fase CI sem consumir produção):
// o front de teste fala com o Worker REAL local embutido no
// test/e2e/serve.mjs, via proxy same-origin em localhost:4200
// (/api/* e /mcp). CSP de produção permite connect-src 'self', então
// os headers servidos seguem idênticos aos de produção. Build:
// `npm run build:e2e` (configuration e2e no angular.json, mesmas
// otimizações de produção; só esta string muda). O build de
// produção continua provado no job ci e pelo sintético pós-deploy.
export const environment = {
  tmdbApiKey: '',
  workerUrl: 'http://localhost:4200',
};
