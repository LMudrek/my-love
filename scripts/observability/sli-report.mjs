// Relatório SLI semanal (fase Observability, REQ-OBS-08).
//
// Lê os runs do workflow sintético (JSON do `gh api`, via stdin ou
// arquivo) e calcula o SLI de disponibilidade dos últimos 7 dias
// contra o SLO de 99%. Imprime markdown para o summary do job e sai
// com código 1 se o error budget da janela estourou (alerta).
//
// Uso no workflow:
//   gh api "repos/<repo>/actions/workflows/synthetic.yml/runs?per_page=100" \
//     | node scripts/observability/sli-report.mjs
import { readFileSync } from 'node:fs';

export const SLO_SYNTHETIC = 0.99;
export const WINDOW_DAYS = 7;

/**
 * SLI a partir dos runs: só runs concluídos dentro da janela contam;
 * sucesso = conclusion 'success'. Sem runs na janela, SLI é null
 * (sem dado não é sucesso — o relatório diz isso e falha).
 */
export function computeSli(runs, now = Date.now(), windowDays = WINDOW_DAYS) {
  const cutoff = now - windowDays * 24 * 60 * 60 * 1000;
  const inWindow = (runs ?? []).filter((r) => {
    const at = Date.parse(r.created_at ?? r.createdAt ?? '');
    return r.status === 'completed' && Number.isFinite(at) && at >= cutoff;
  });
  const successes = inWindow.filter((r) => r.conclusion === 'success').length;
  const total = inWindow.length;
  const sli = total === 0 ? null : successes / total;
  return {
    total,
    successes,
    failures: total - successes,
    sli,
    slo: SLO_SYNTHETIC,
    withinBudget: sli !== null && sli >= SLO_SYNTHETIC,
  };
}

export function formatReport(result) {
  const pct = result.sli === null ? 'sem dados' : `${(result.sli * 100).toFixed(2)}%`;
  const lines = [
    '## SLI semanal — sintético de produção',
    '',
    `- Janela: últimos ${WINDOW_DAYS} dias`,
    `- Checks: ${result.total} (${result.successes} ok, ${result.failures} falha)`,
    `- SLI (sucesso do sintético): **${pct}**`,
    `- SLO: ${(result.slo * 100).toFixed(0)}% — ${result.withinBudget ? 'dentro do error budget ✅' : 'FORA do error budget ❌'}`,
    '',
    'Detalhe de SLIs/SLOs, queries e runbook: `OBSERVABILITY.md`.',
  ];
  if (!result.withinBudget) {
    lines.push(
      '',
      'Error budget estourado: congelar feature nova até a causa ser corrigida (OBSERVABILITY.md).',
    );
  }
  return lines.join('\n');
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const raw = readFileSync(0, 'utf8');
  const parsed = JSON.parse(raw);
  const runs = parsed.workflow_runs ?? parsed;
  const result = computeSli(runs);
  console.log(formatReport(result));
  process.exit(result.withinBudget ? 0 : 1);
}
