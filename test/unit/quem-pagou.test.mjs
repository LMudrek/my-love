// Quem pagou quanto (aba Casamento): divisão editável do já pago entre
// Leonardo e Júlia — validação, soma por pessoa, selo do card,
// compatibilidade com dado antigo sem os campos e merge com cliente
// antigo que não conhece os campos.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createVendorItem,
  paidByPersonSummary,
  vendorPaidBy,
} from '../../out-tsc/tests/domain/modules/wedding.js';
import { emptySyncState, mergeSyncStates } from '../../out-tsc/tests/domain/sync/merge.js';
import { parseSyncState } from '../../out-tsc/tests/domain/sync/validation.js';

function vendor(id, partial = {}) {
  return createVendorItem(
    id,
    { name: 'Fornecedor', totalBRL: 10000, paidBRL: 5000, status: 'fechado', ...partial },
    1000,
  );
}

describe('quem pagou quanto — domínio', () => {
  it('cria fornecedor com divisão e carimba os campos novos', () => {
    const item = vendor('v1', { paidByLeonardoBRL: 3000, paidByJuliaBRL: 2000 });
    assert.equal(item.paidByLeonardoBRL, 3000);
    assert.equal(item.paidByJuliaBRL, 2000);
    assert.equal(item.fieldAt.paidByLeonardoBRL, 1000);
    assert.equal(item.fieldAt.paidByJuliaBRL, 1000);
  });

  it('sem divisão, os campos nascem null', () => {
    const item = vendor('v1');
    assert.equal(item.paidByLeonardoBRL, null);
    assert.equal(item.paidByJuliaBRL, null);
  });

  it('rejeita valor negativo na divisão', () => {
    assert.throws(
      () => vendor('v1', { paidByLeonardoBRL: -1 }),
      /não podem ser negativos/,
    );
    assert.throws(() => vendor('v1', { paidByJuliaBRL: -0.01 }), /não podem ser negativos/);
  });

  it('rejeita soma da divisão maior que o já pago', () => {
    assert.throws(
      () => vendor('v1', { paidBRL: 4800, paidByLeonardoBRL: 3000, paidByJuliaBRL: 2000 }),
      /não pode passar do já pago/,
    );
  });

  it('aceita soma igual ao já pago e divisão parcial', () => {
    assert.equal(
      vendor('v1', { paidBRL: 4800, paidByLeonardoBRL: 2400, paidByJuliaBRL: 2400 })
        .paidByJuliaBRL,
      2400,
    );
    assert.equal(vendor('v2', { paidByLeonardoBRL: 5000 }).paidByLeonardoBRL, 5000);
  });

  it('resumo por pessoa soma só fechados e sinaliza ausência de dados', () => {
    const vendors = [
      vendor('v1', { paidByLeonardoBRL: 3000, paidByJuliaBRL: 2000 }),
      vendor('v2', { paidBRL: 6500, paidByLeonardoBRL: 6500, paidByJuliaBRL: 0 }),
      vendor('v3', { status: 'cotando', paidByLeonardoBRL: 999, paidByJuliaBRL: 999 }),
      vendor('v4'),
    ];
    assert.deepEqual(paidByPersonSummary(vendors), {
      leonardoBRL: 9500,
      juliaBRL: 2000,
      hasData: true,
    });
    assert.deepEqual(paidByPersonSummary([vendor('v5')]), {
      leonardoBRL: 0,
      juliaBRL: 0,
      hasData: false,
    });
  });

  it('selo do card: dividido, só um, ou nenhum', () => {
    assert.deepEqual(
      vendorPaidBy(vendor('v1', { paidByLeonardoBRL: 2400, paidByJuliaBRL: 2400 })),
      { kind: 'split', leonardoBRL: 2400, juliaBRL: 2400 },
    );
    assert.deepEqual(vendorPaidBy(vendor('v2', { paidBRL: 6500, paidByLeonardoBRL: 6500, paidByJuliaBRL: 0 })), {
      kind: 'leonardo',
    });
    assert.deepEqual(vendorPaidBy(vendor('v3', { paidByJuliaBRL: 2135 })), { kind: 'julia' });
    assert.deepEqual(vendorPaidBy(vendor('v4')), { kind: 'none' });
  });
});

describe('quem pagou quanto — compatibilidade', () => {
  it('dado antigo sem os campos é lido com null, sem descartar', () => {
    const parsed = parseSyncState({
      vendors: [
        {
          id: 'v1',
          name: 'Foto',
          service: '',
          contact: '',
          totalBRL: 16000,
          paidBRL: 4800,
          dueDate: '2028-07-19',
          notes: '',
          status: 'fechado',
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    });
    assert.equal(parsed.vendors.length, 1);
    assert.equal(parsed.vendors[0].paidByLeonardoBRL, null);
    assert.equal(parsed.vendors[0].paidByJuliaBRL, null);
  });

  it('cliente antigo sem os campos não apaga a divisão no merge', () => {
    const novo = vendor('v1', { paidByLeonardoBRL: 2400, paidByJuliaBRL: 2400 });
    // Versão que um cliente antigo devolveria: mesmos campos conhecidos,
    // sem os novos e sem carimbo deles, editada depois (updatedAt maior).
    const antigo = { ...novo, notes: 'editado no aparelho antigo', updatedAt: 2000 };
    delete antigo.paidByLeonardoBRL;
    delete antigo.paidByJuliaBRL;
    antigo.fieldAt = { ...novo.fieldAt, notes: 2000 };
    delete antigo.fieldAt.paidByLeonardoBRL;
    delete antigo.fieldAt.paidByJuliaBRL;

    for (const merged of [
      mergeSyncStates({ ...emptySyncState(), vendors: [novo] }, { ...emptySyncState(), vendors: [antigo] }),
      mergeSyncStates({ ...emptySyncState(), vendors: [antigo] }, { ...emptySyncState(), vendors: [novo] }),
    ]) {
      assert.equal(merged.vendors[0].paidByLeonardoBRL, 2400);
      assert.equal(merged.vendors[0].paidByJuliaBRL, 2400);
      assert.equal(merged.vendors[0].notes, 'editado no aparelho antigo');
    }
  });
});

describe('estimativa x realidade', () => {
  it('deriva fechado, % e ainda falta fechar sem inventar', async () => {
    const { estimateSummary, vendorEstimateVariance } = await import(
      '../../out-tsc/tests/domain/modules/wedding.js'
    );
    const vendors = [
      vendor('v1', { totalBRL: 16000, paidBRL: 4800, estimatedBRL: 13500 }),
      vendor('v2', { totalBRL: 28000, paidBRL: 5600, estimatedBRL: 28000 }),
      vendor('v3', { status: 'cotando', totalBRL: 999, estimatedBRL: 999 }),
    ];
    const summary = estimateSummary(vendors, 246655);
    assert.equal(summary.closedBRL, 44000);
    assert.equal(summary.paidBRL, 10400);
    assert.ok(Math.abs(summary.closedPercent - (44000 / 246655) * 100) < 0.001);
    assert.equal(summary.stillToCloseBRL, 246655 - 41500);
    // Sem estimativa total: derivados ausentes, nada inventado.
    assert.equal(estimateSummary(vendors, null).closedPercent, null);
    assert.equal(estimateSummary(vendors, null).stillToCloseBRL, null);
    // Variância do card.
    assert.ok(Math.abs(vendorEstimateVariance(vendors[0]) - (2500 / 13500) * 100) < 0.001);
    assert.equal(vendorEstimateVariance(vendors[1]), 0);
    assert.equal(vendorEstimateVariance(vendor('v9')), null);
  });

  it('rejeita estimativa negativa e lê dado antigo sem os campos', async () => {
    const { createWeddingConfig } = await import(
      '../../out-tsc/tests/domain/modules/wedding.js'
    );
    assert.throws(() => vendor('v1', { estimatedBRL: -1 }), /não podem ser negativos/);
    assert.throws(() => createWeddingConfig('2028-08-19', 1000, -5), /não pode ser negativa/);
    const parsed = parseSyncState({
      wedding: [{ id: 'casamento-data', date: '2028-08-19', createdAt: 1, updatedAt: 1 }],
      vendors: [
        {
          id: 'v1', name: 'Foto', service: '', contact: '', totalBRL: 16000,
          paidBRL: 4800, dueDate: null, notes: '', status: 'fechado',
          createdAt: 1, updatedAt: 1,
        },
      ],
    });
    assert.equal(parsed.wedding[0].estimatedTotalBRL, null);
    assert.equal(parsed.vendors[0].estimatedBRL, null);
  });
});

describe('alinhamento com o orçamento (painel e card)', () => {
  it('deriva variância geral, % pago e alinhamento sem inventar', async () => {
    const { estimateSummary, budgetAlignment, vendorAlignment, vendorPaidPercent } =
      await import('../../out-tsc/tests/domain/modules/wedding.js');
    const vendors = [
      vendor('v1', { totalBRL: 16000, paidBRL: 4800, estimatedBRL: 13500 }),
      vendor('v2', { totalBRL: 28000, paidBRL: 5600, estimatedBRL: 28000 }),
      vendor('v3', { totalBRL: 3000, paidBRL: 3000 }),
    ];
    const summary = estimateSummary(vendors, 246655);
    assert.equal(summary.estimatedClosedBRL, 41500);
    assert.ok(Math.abs(summary.variancePercent - (2500 / 41500) * 100) < 0.001);
    assert.ok(Math.abs(summary.paidPercent - (13400 / 47000) * 100) < 0.001);
    assert.equal(budgetAlignment(summary), 'acima');
    assert.equal(vendorAlignment(vendors[0]), 'acima');
    assert.equal(vendorAlignment(vendors[1]), 'dentro');
    assert.equal(vendorAlignment(vendors[2]), 'sem-estimativa');
    assert.equal(vendorPaidPercent(vendors[0]), 30);
    assert.equal(vendorPaidPercent(vendor('v9', { totalBRL: null })), null);
    // Sem estimativa nenhuma: alinhamento honesto, nada inventado.
    const semEstimativa = estimateSummary([vendors[2]], null);
    assert.equal(semEstimativa.variancePercent, null);
    assert.equal(budgetAlignment(semEstimativa), 'sem-estimativa');
  });
});
