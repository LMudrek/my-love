// Runner BDD mínimo, em Node puro, para arquivos .feature em pt-BR.
// Uso: node test/bdd/run.mjs [pasta-de-features]
//   (padrão: test/bdd/features)
//
// Formato suportado (subset do Gherkin, sem dependências):
//   Funcionalidade: ...
//   Cenário: ...
//     Dado <passo>
//     Quando <passo>
//     Então <passo>
//     E <passo>        (herda a palavra-chave do passo anterior)
//     Mas <passo>      (idem)
//   # comentários e linhas em branco são ignorados.
//
// Os passos são definidos em test/bdd/steps/*.mjs. Cada arquivo exporta
// `steps`: um array de { match, fn }, onde `match` é uma RegExp (ou string
// exata) e `fn(ctx, ...grupos)` é a implementação do passo. `ctx` é um
// objeto novo por cenário.
// Um passo sem definição registrada falha o cenário com mensagem clara.
// Saída: resumo por cenário; exit code 1 se algum cenário falhar.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FEATURES_DIR = path.resolve(process.argv[2] ?? path.join(__dirname, 'features'));
const STEPS_DIR = path.join(__dirname, 'steps');

const STEP_KEYWORDS = ['Dado', 'Quando', 'Então', 'E', 'Mas'];

function parseFeature(text, file) {
  const scenarios = [];
  let current = null;
  let lastKeyword = null;
  let featureName = '(sem nome)';

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('Funcionalidade:')) {
      featureName = line.slice('Funcionalidade:'.length).trim();
      continue;
    }
    if (line.startsWith('Cenário:')) {
      current = { name: line.slice('Cenário:'.length).trim(), steps: [] };
      scenarios.push(current);
      lastKeyword = null;
      continue;
    }

    const keyword = STEP_KEYWORDS.find((k) => line.startsWith(k + ' '));
    if (keyword && current) {
      const effective = keyword === 'E' || keyword === 'Mas' ? (lastKeyword ?? keyword) : keyword;
      lastKeyword = effective;
      current.steps.push({ keyword: effective, text: line.slice(keyword.length + 1).trim() });
      continue;
    }

    throw new Error(`${file}: linha não reconhecida: "${rawLine}"`);
  }

  return { featureName, scenarios };
}

async function loadSteps() {
  const registry = [];
  let files = [];
  try {
    files = (await readdir(STEPS_DIR)).filter((f) => f.endsWith('.mjs')).sort();
  } catch {
    // Sem pasta de steps: nenhum passo registrado (cenários falham com
    // "passo sem definição", o que é o comportamento esperado).
  }
  for (const file of files) {
    const mod = await import(pathToFileURL(path.join(STEPS_DIR, file)).href);
    const defs = mod.steps ?? mod.default ?? [];
    for (const def of defs) {
      registry.push({
        match: typeof def.match === 'string' ? new RegExp(`^${escapeRegExp(def.match)}$`) : def.match,
        fn: def.fn,
        source: file,
      });
    }
  }
  return registry;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findStep(registry, text) {
  for (const def of registry) {
    const m = def.match.exec(text);
    if (m) return { def, groups: m.slice(1) };
  }
  return null;
}

async function main() {
  const registry = await loadSteps();
  const featureFiles = (await readdir(FEATURES_DIR))
    .filter((f) => f.endsWith('.feature'))
    .sort();

  if (featureFiles.length === 0) {
    console.log(`Nenhum .feature em ${FEATURES_DIR}`);
    process.exit(1);
  }

  let passed = 0;
  let failed = 0;
  const failures = [];

  for (const file of featureFiles) {
    const fullPath = path.join(FEATURES_DIR, file);
    const { featureName, scenarios } = parseFeature(await readFile(fullPath, 'utf8'), file);
    console.log(`\n${file} — Funcionalidade: ${featureName}`);

    for (const scenario of scenarios) {
      const ctx = {};
      let ok = true;
      let error = null;
      try {
        for (const step of scenario.steps) {
          const found = findStep(registry, step.text);
          if (!found) {
            throw new Error(`passo sem definição: "${step.keyword} ${step.text}"`);
          }
          await found.def.fn(ctx, ...found.groups);
        }
      } catch (err) {
        ok = false;
        error = err;
      }

      if (ok) {
        passed++;
        console.log(`  ✓ Cenário: ${scenario.name}`);
      } else {
        failed++;
        console.log(`  ✗ Cenário: ${scenario.name}`);
        console.log(`      ${error.message}`);
        failures.push(`${file} :: ${scenario.name} — ${error.message}`);
      }
    }
  }

  console.log(`\nBDD: ${passed} cenário(s) passou(ram), ${failed} falhou(ram).`);
  if (failed > 0) {
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
