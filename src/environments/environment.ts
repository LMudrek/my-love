/**
 * Chave do TMDB: deixar vazia até o Leonardo criar a conta gratuita.
 * NÃO inventar chave. Quando houver, preencher aqui e registrar o
 * TmdbSearchAdapter no TITLE_SEARCH_PORT (app.config.ts). A chave é do Leonardo, vinculada
 * à conta dele em themoviedb.org.
 *
 * URL do Worker Cloudflare: deixar vazia até o Leonardo criar o
 * Worker + D1 (ver README, seção Cloudflare). Sem URL, o app funciona
 * só com localStorage, idêntico ao MVP 1. Com URL, a seção
 * "Nossa central" aparece e os dados sincronizam entre os dois.
 * NENHUM segredo vai aqui: a URL do Worker é pública, o token de
 * cada membro é gerado pelo Worker e guardado no navegador de cada um.
 */
export const environment = {
  tmdbApiKey: '',
  workerUrl: 'https://central-do-casal-api.leoonardomudrek.workers.dev',
};
