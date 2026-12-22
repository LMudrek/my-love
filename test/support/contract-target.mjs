// Alvo da suíte de contrato (fase CI sem consumir produção,
// 21/12/2026): por padrão o Worker REAL local (test/support/
// local-worker.ts — handler + migrações reais, D1 falso em memória,
// porta efêmera), ZERO toque em produção e zero quota Cloudflare.
//
// Modo live é explícito: WORKER_URL setada no ambiente (script
// `npm run test:contract:live` ou URL manual). Só nesse modo a sonda
// de transição (probe-worker.mjs) roda, para contrato live contra um
// Worker publicado antigo pular em vez de falhar; localmente o código
// é sempre o do PR, então isNewWorker é true por construção e nenhum
// teste pula por transição.
//
// Um Worker + banco novo por arquivo de teste (cada arquivo é um
// processo no node:test): orçamentos de rate limit resetam por
// arquivo e a contagem exata do zz-rate-limit vale por construção.
// Feche com target.close() num after() do arquivo.
import { startLocalWorker } from './local-worker.ts';
import { probeWorkerNew } from '../contract/probe-worker.mjs';

/**
 * @param {{ probe?: boolean }} [options] probe=true pede a sonda de
 * transição no modo live (arquivos que dependem de Worker novo).
 * @returns {Promise<{url: string, live: boolean, db: object|null,
 *   isNewWorker: boolean, close: () => Promise<void>}>}
 */
export async function resolveContractTarget({ probe = false } = {}) {
  const liveUrl = process.env.WORKER_URL;
  if (liveUrl) {
    return {
      url: liveUrl,
      live: true,
      db: null,
      isNewWorker: probe ? await probeWorkerNew(liveUrl) : true,
      close: async () => {},
    };
  }
  const local = await startLocalWorker();
  return {
    url: local.url,
    live: false,
    db: local.db,
    isNewWorker: true,
    close: () => local.close(),
  };
}
