// ESLint flat config — Central do Casal (Fase 0 de lints, T1 da spec
// hexagonal). Um portão só (`npm run lint`) para app Angular, Worker,
// testes e configs.
//
// Error × warning, de propósito:
// - ERROR: o que já está limpo hoje e não pode regredir — fronteiras de
//   arquitetura, `any` novo, imports proibidos, regras recomendadas
//   Angular/TS, acessibilidade de template que já passa.
// - WARNING (baseline registrada, com plano): o que exige refatoração
//   maior já planejada — OnPush nos 7 componentes (T18, Fase 2 da
//   evolução hexagonal) e `confirm()` nativo (T19). Warning não barra o
//   CI hoje; vira error na fase que corrige. Nada é desligado em
//   silêncio: cada exceção tem comentário com o motivo e o destino.
import angular from 'angular-eslint';
import tseslint from 'typescript-eslint';

const nodeGlobals = {
  console: 'readonly',
  process: 'readonly',
  Buffer: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  setImmediate: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  fetch: 'readonly',
  crypto: 'readonly',
  TextEncoder: 'readonly',
  TextDecoder: 'readonly',
  AbortController: 'readonly',
  navigator: 'readonly',
  localStorage: 'readonly',
  document: 'readonly',
  window: 'readonly',
  confirm: 'readonly',
  FileReader: 'readonly',
  Blob: 'readonly',
  structuredClone: 'readonly',
  // Usado dentro de page.evaluate() no sintético (contexto do navegador).
  getComputedStyle: 'readonly',
};

const safetyRules = {
  'no-debugger': 'error',
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  eqeqeq: ['error', 'always', { null: 'ignore' }],
};

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'out-tsc/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'synthetic-results/**',
      '.angular/**',
      // worker/src/index.js é código morto (wrangler usa src/index.ts);
      // a T26 o deleta. Lintar o duplicado só geraria ruído até lá.
      'worker/src/index.js',
    ],
  },

  // ---- App Angular (src/) ----
  {
    files: ['src/**/*.ts'],
    extends: [...tseslint.configs.recommended, ...angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      ...safetyRules,
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'app', style: 'camelCase' },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'app', style: 'kebab-case' },
      ],
      '@angular-eslint/prefer-standalone': 'error',
      // Baseline: nenhum componente usa OnPush hoje. Warning até a T18
      // (Fase 2 hexagonal), quando vira error.
      '@angular-eslint/prefer-on-push-component-change-detection': 'warn',
      // Baseline: 3 confirm() nativos (App, Couple ×2). Warning até a
      // T19 trocar pelo diálogo próprio, quando vira error.
      'no-alert': 'warn',
      'no-console': ['warn', { allow: ['error', 'warn'] }],
      // O front não importa Worker nem testes.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/worker/**', '**/test/**'],
              message: 'O front não importa código do Worker nem de testes.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
    rules: {
      '@angular-eslint/template/prefer-control-flow': 'error',
    },
  },

  // ---- Fronteiras hexagonais (preparadas; apertam nas fases seguintes) ----
  // domain/: puro — zero Angular/rxjs/DOM/fetch/storage, só domínio.
  {
    files: ['src/app/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@angular/*',
                'rxjs',
                'rxjs/*',
                '**/infrastructure/**',
                '**/application/**',
                '**/presentation/**',
                '**/core/**',
                '**/features/**',
                '**/shared/**',
              ],
              message: 'Domínio puro: não importa Angular, rxjs nem camadas externas.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'Domínio puro: storage é adaptador (porta).' },
        { name: 'document', message: 'Domínio puro: sem DOM.' },
        { name: 'window', message: 'Domínio puro: sem DOM.' },
        { name: 'fetch', message: 'Domínio puro: rede é adaptador (porta).' },
        { name: 'navigator', message: 'Domínio puro: sem navegador.' },
      ],
    },
  },
  // application/: casos de uso — só domínio e portas.
  {
    files: ['src/app/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@angular/*',
                '**/infrastructure/**',
                '**/presentation/**',
                '**/core/**',
                '**/features/**',
                '**/shared/**',
              ],
              message: 'Aplicação depende só de domínio/portas.',
            },
          ],
        },
      ],
    },
  },
  // presentation/ (facades) + estrutura atual (features/, shared/, app.ts):
  // UI nunca importa adaptador direto — passa por facade/caso de uso.
  {
    files: [
      'src/app/presentation/**/*.ts',
      'src/app/features/**/*.ts',
      'src/app/shared/**/*.ts',
      'src/app/app.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/infrastructure/**', '**/worker/**', '**/test/**'],
              message: 'Apresentação não importa infraestrutura direto.',
            },
          ],
        },
      ],
    },
  },
  // Componentes (features/, shared/, app.ts) falam só com facades (T16):
  // importar a casca de estado/sync direto é erro. As facades em
  // presentation/ são a única ponte até a T21 aposentar o core/.
  {
    files: ['src/app/features/**/*.ts', 'src/app/shared/**/*.ts', 'src/app/app.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/infrastructure/**', '**/worker/**', '**/test/**'],
              message: 'Apresentação não importa infraestrutura direto.',
            },
            {
              group: ['**/core/services/**'],
              message: 'Componente fala com a facade da feature (T16), não com o serviço.',
            },
          ],
        },
      ],
    },
  },
  // infrastructure/: implementa portas; não conhece UI nem casos de uso.
  {
    files: ['src/app/infrastructure/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/presentation/**', '**/features/**', '**/shared/**', '**/application/**'],
              message: 'Adaptador não importa apresentação nem aplicação.',
            },
          ],
        },
      ],
    },
  },
  // core/ (estrutura atual, morre na T21): não depende da UI.
  {
    files: ['src/app/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/features/**', '**/shared/**', '**/presentation/**'],
              message: 'core/ não importa componentes de UI.',
            },
          ],
        },
      ],
    },
  },

  // ---- Worker (worker/src/*.ts) ----
  {
    files: ['worker/src/**/*.ts'],
    extends: [...tseslint.configs.recommended],
    rules: {
      ...safetyRules,
      // console.log É o log estruturado (Workers Logs) — produto, não debug.
      'no-console': ['warn', { allow: ['error', 'warn', 'log'] }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/src/app/**', '@angular/*', 'rxjs', 'rxjs/*'],
              message: 'O Worker não importa código do front.',
            },
          ],
        },
      ],
    },
  },

  // ---- Testes TS (E2E) e config do Playwright ----
  {
    files: ['test/**/*.ts', 'playwright.config.ts'],
    extends: [...tseslint.configs.recommended],
    languageOptions: { globals: nodeGlobals },
    rules: {
      ...safetyRules,
    },
  },

  // ---- JavaScript ESM: testes .mjs, scripts de lint, esta config ----
  {
    files: ['test/**/*.mjs', 'scripts/**/*.mjs', 'eslint.config.mjs', 'stylelint.config.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: nodeGlobals,
    },
    rules: {
      ...safetyRules,
      'no-undef': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
);
