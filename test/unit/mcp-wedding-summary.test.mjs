// Paridade casamento_resumo × domínio (T4, REQ-MCP-27): as fórmulas do
// Worker são espelho de domain/modules/wedding.ts; aqui os dois lados
// rodam sobre as mesmas fixtures e precisam bater número a número.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { casamentoResumo } from '../../worker/src/mcp-tools.ts';
import {
  budgetAlignment,
  estimateSummary,
  paidByPersonSummary,
  vendorDeadlines,
  weddingDaysRemaining,
  weddingSummary,
} from '../../out-tsc/tests/domain/modules/wedding.js';

const TODAY = '2026-12-21';

function vendor(partial) {
  return {
    id: partial.id,
    createdAt: 1,
    name: partial.name ?? partial.id,
    service: '',
    contact: 'contato que não pode vazar',
    totalBRL: null,
    paidBRL: null,
    paidByLeonardoBRL: null,
    paidByJuliaBRL: null,
    estimatedBRL: null,
    dueDate: null,
    notes: 'nota que não pode vazar',
    status: 'cotando',
    ...partial,
  };
}

const FIXTURES = [
  { name: 'sem fornecedor e sem config', vendors: [], config: undefined },
  {
    name: 'só cotando',
    vendors: [vendor({ id: 'a', totalBRL: 1000, status: 'cotando' })],
    config: { id: 'casamento-data', createdAt: 1, date: '2028-08-19', estimatedTotalBRL: null },
  },
  {
    name: 'fechados com divisão, estimativa e prazos',
    vendors: [
      vendor({
        id: 'foto',
        name: 'Foto',
        status: 'fechado',
        totalBRL: 16000,
        paidBRL: 4800,
        paidByLeonardoBRL: 2400,
        paidByJuliaBRL: 2400,
        estimatedBRL: 15000,
        dueDate: '2026-12-01',
      }),
      vendor({
        id: 'local',
        name: 'Local',
        status: 'fechado',
        totalBRL: 28000,
        paidBRL: 5600,
        paidByLeonardoBRL: 5600,
        paidByJuliaBRL: 0,
        estimatedBRL: 28000,
        dueDate: '2027-01-30',
      }),
      vendor({ id: 'dj', name: 'DJ', status: 'fechado', totalBRL: 11970, paidBRL: 11970 }),
      vendor({ id: 'decor', name: 'Decoração', status: 'cotando', totalBRL: 25000 }),
    ],
    config: { id: 'casamento-data', createdAt: 1, date: '2028-08-19', estimatedTotalBRL: 246655 },
  },
  {
    name: 'config sem data nem estimativa',
    vendors: [vendor({ id: 'a', status: 'fechado', totalBRL: 500, paidBRL: 700 })],
    config: { id: 'casamento-data', createdAt: 1, date: null, estimatedTotalBRL: null },
  },
];

describe('casamento_resumo bate com o domínio', () => {
  for (const fixture of FIXTURES) {
    it(fixture.name, () => {
      const result = casamentoResumo(fixture.vendors, fixture.config, TODAY);
      const summary = weddingSummary(fixture.vendors);
      assert.equal(result.totalBRL, summary.totalBRL);
      assert.equal(result.paidBRL, summary.paidBRL);
      assert.equal(result.remainingBRL, summary.remainingBRL);
      assert.deepEqual(result.paidBy, paidByPersonSummary(fixture.vendors));
      const estimate = estimateSummary(
        fixture.vendors,
        fixture.config?.estimatedTotalBRL ?? null,
      );
      assert.deepEqual(result.estimate, estimate);
      assert.equal(result.budgetAlignment, budgetAlignment(estimate));
      assert.deepEqual(
        result.deadlines,
        vendorDeadlines(fixture.vendors, TODAY).map((d) => ({
          vendorId: d.vendor.id,
          name: d.vendor.name,
          dueDate: d.dueDate,
          remainingBRL: d.remainingBRL,
          overdue: d.overdue,
        })),
      );
      const date = fixture.config?.date ?? null;
      assert.equal(result.weddingDate, date);
      assert.equal(
        result.weddingDaysRemaining,
        date === null ? null : weddingDaysRemaining(date, TODAY),
      );
      assert.ok(!JSON.stringify(result).includes('não pode vazar'));
    });
  }
});
