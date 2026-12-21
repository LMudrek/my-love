// Checagem de segredos óbvios (Fase 0 de lints).
//
// Não é um scanner completo (isso seria gitleaks/trufflehog, binário de
// terceiro): é a rede barata contra o acidente clássico de colar um
// token real no código. Procura formatos de segredo conhecidos nos
// arquivos de texto do projeto, fora de dependências e artefatos.
// Sai com código 1 se achar algo — sem imprimir o valor encontrado.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'out-tsc',
  '.angular',
  '.git',
  'test-results',
  'playwright-report',
  'synthetic-results',
]);
const TEXT_EXTS = new Set([
  '.ts',
  '.js',
  '.mjs',
  '.json',
  '.jsonc',
  '.yml',
  '.yaml',
  '.md',
  '.html',
  '.css',
  '.sql',
  '.txt',
  '.toml',
]);

const PATTERNS = [
  { name: 'token clássico do GitHub (ghp_)', re: /\bghp_[A-Za-z0-9]{30,}\b/ },
  { name: 'token fino do GitHub (github_pat_)', re: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/ },
  { name: 'chave de acesso AWS (AKIA)', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'chave privada PEM', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'token do Slack (xoxb/xoxp)', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'chave de API do Google (AIza)', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
];

const problems = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      walk(path);
    } else if (TEXT_EXTS.has(extname(entry)) && stat.size < 1024 * 1024) {
      const text = readFileSync(path, 'utf8');
      for (const { name, re } of PATTERNS) {
        if (re.test(text)) problems.push(`${path}: possível ${name}`);
      }
    }
  }
}

walk('.');

if (problems.length > 0) {
  console.error('Checagem de segredos falhou (valor não impresso de propósito):');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('Checagem de segredos ok (nenhum formato de segredo conhecido).');
