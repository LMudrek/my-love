// BDD de layout: contrato enxuto sobre a auditoria E2E existente.
// A medição real (geometria/prints) vive em test/e2e/audit-layout.spec.ts;
// aqui só garantimos que a cobertura combinada continua lá, sem inflar
// a suíte com um cenário copiado por aba.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const audit = readFileSync(path.join(root, 'test/e2e/audit-layout.spec.ts'), 'utf8');
const styles = readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const wedding = readFileSync(
  path.join(root, 'src/app/presentation/wedding/wedding.component.ts'),
  'utf8',
);

const TABS = [
  'Início', 'Filmes e séries', 'Rolês', 'Agenda', 'Casamento',
  'Viagens', 'Desejos', 'Mercado', 'Renda', 'Gastos',
];

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

export const steps = [
  {
    match: 'que a auditoria percorre as 10 abas em desktop e mobile',
    fn: () => {
      for (const tab of TABS) assert(audit.includes(`'${tab}'`), `aba fora da auditoria: ${tab}`);
      assert(audit.includes("name: 'desktop'") && audit.includes("name: 'mobile'"), 'viewports');
    },
  },
  {
    match: 'ela coleta as violações numa passada única por estado',
    fn: () => assert(audit.includes('async function layoutProblems'), 'layoutProblems único'),
  },
  {
    match: 'não há overflow horizontal, botão sobreposto nem alvo menor que 44px',
    fn: () => {
      assert(audit.includes('overflow horizontal'), 'overflow');
      assert(audit.includes('sobrepostos'), 'sobreposição');
      assert(audit.includes('rect.height < 44'), 'alvo 44px');
    },
  },
  {
    match: 'nenhum texto estoura a própria caixa',
    fn: () => assert(audit.includes('texto estourando'), 'texto estourando'),
  },
  {
    match: 'que os formulários estão abertos, incluindo a engrenagem do Casamento',
    fn: () => assert(audit.includes('Configurar casamento'), 'estado engrenagem'),
  },
  {
    match: 'a auditoria mede cada input, select e textarea visível',
    fn: () => assert(audit.includes("'input, select, textarea'"), 'medição de campos'),
  },
  {
    match: 'nenhum campo passa do pai nem da viewport',
    fn: () => {
      assert(audit.includes('campo estourando o pai'), 'campo x pai');
      assert(styles.includes("input[type='date']"), 'contenção global date/time');
    },
  },
  {
    match: 'que o botão "Adicionar fornecedor" e os formulários estão visíveis',
    fn: () => assert(wedding.includes('add-vendor'), 'classe do botão adicionar'),
  },
  {
    match: 'a auditoria mede o vão para os blocos vizinhos',
    fn: () => assert(audit.includes('form.form, .add-vendor'), 'medição de respiro'),
  },
  {
    match: 'o respiro é de pelo menos 12px acima e abaixo',
    fn: () => {
      assert(audit.includes('gap < 12'), 'respiro mínimo 12px');
      assert(wedding.includes('.add-vendor{display:block;margin:16px 0}'), 'respiro do botão');
    },
  },
];
