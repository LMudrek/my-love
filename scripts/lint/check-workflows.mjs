// Lint de workflows do GitHub Actions (Fase 0 de lints).
//
// Equivalente viável ao actionlint sem baixar binário de terceiro no CI
// (cadeia de suprimento): valida o que de fato protege este repo —
//   1. YAML bem-formado (parse de verdade, com a lib `yaml`);
//   2. estrutura mínima: `name`, gatilho (`on`) e `jobs` com `runs-on`;
//   3. toda action externa fixada por SHA completo de 40 hex (convenção
//      vigente desde a T2/S-14 — tag móvel é vetor de supply chain);
//   4. sem `pull_request_target` (gatilho perigoso com secrets).
// Sai com código 1 e lista os problemas se algo falhar.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

const dir = '.github/workflows';
const problems = [];

for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))) {
  const path = join(dir, file);
  const text = readFileSync(path, 'utf8');
  let doc;
  try {
    doc = parse(text);
  } catch (err) {
    problems.push(`${path}: YAML inválido — ${err.message}`);
    continue;
  }
  if (!doc || typeof doc !== 'object') {
    problems.push(`${path}: documento vazio ou não-objeto`);
    continue;
  }
  if (!doc.name) problems.push(`${path}: sem "name"`);
  // YAML 1.1 lê a chave `on` como booleano true; a lib `yaml` (1.2) lê
  // como string "on". Aceitar os dois para não depender do parser.
  const trigger = doc.on ?? doc[true];
  if (!trigger) problems.push(`${path}: sem gatilho ("on")`);
  if (trigger && typeof trigger === 'object' && 'pull_request_target' in trigger) {
    problems.push(`${path}: pull_request_target proibido (secrets + código de PR)`);
  }
  if (!doc.jobs || typeof doc.jobs !== 'object' || Object.keys(doc.jobs).length === 0) {
    problems.push(`${path}: sem jobs`);
    continue;
  }
  for (const [jobName, job] of Object.entries(doc.jobs)) {
    if (!job || typeof job !== 'object') {
      problems.push(`${path}: job "${jobName}" inválido`);
      continue;
    }
    if (!job['runs-on'] && !job.uses) {
      problems.push(`${path}: job "${jobName}" sem runs-on`);
    }
    for (const step of job.steps ?? []) {
      const uses = step?.uses;
      if (!uses) continue;
      // Action local (./...) ou de container não se fixa por SHA.
      if (uses.startsWith('./') || uses.startsWith('docker://')) continue;
      if (!/^[^@\s]+@[0-9a-f]{40}$/.test(uses)) {
        problems.push(`${path}: action não fixada por SHA completo: ${uses}`);
      }
    }
  }
}

if (problems.length > 0) {
  console.error('Lint de workflows falhou:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('Lint de workflows ok (YAML, estrutura, actions fixadas por SHA).');
