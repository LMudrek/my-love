// SyncStateV2 (F3): coleções tipadas dos módulos novos, merge com
// fieldAt, limpar campo propagando, tombstones de kinds novos, apagar
// tudo completo, export v2 / import v1+v2 e compatibilidade com dados
// antigos (localStorage/resposta de Worker antigo).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAgendaItem, editAgendaItem } from '../../out-tsc/tests/domain/modules/agenda.js';
import {
  createIncomeItem,
  editIncomeItem,
} from '../../out-tsc/tests/domain/modules/finance.js';
import {
  createVendorItem,
  editVendorItem,
  vendorDeadlines,
  weddingDaysRemaining,
  weddingSummary,
} from '../../out-tsc/tests/domain/modules/wedding.js';
import { emptySyncState, mergeSyncStates } from '../../out-tsc/tests/domain/sync/merge.js';
import { hasLocalData } from '../../out-tsc/tests/domain/sync/sync-decision.js';
import { clearAllState, importIntoState } from '../../out-tsc/tests/domain/sync/tombstones.js';
import {
  ImportValidationError,
  parseImport,
  parseStoredState,
  parseSyncState,
} from '../../out-tsc/tests/domain/sync/validation.js';

function agenda(id = 'a1', partial = {}) {
  return {
    ...createAgendaItem(
      id,
      { title: 'Dentista', date: '2026-12-24', time: '10:00', type: 'compromisso' },
      1000,
    ),
    ...partial,
  };
}

describe('merge V2 com fieldAt', () => {
  it('edições concorrentes em campos diferentes do mesmo item convivem', () => {
    const base = createIncomeItem({ month: '2026-12', incomeJuliaBRL: 100, incomeLeonardoBRL: 200 }, 1000);
    const leo = editIncomeItem(base, { month: '2026-12', incomeJuliaBRL: 100, incomeLeonardoBRL: 250 }, 3000);
    const julia = editIncomeItem(base, { month: '2026-12', incomeJuliaBRL: 150, incomeLeonardoBRL: 200 }, 2000);
    // Mesmo id determinístico: os dois criaram/editam o mesmo mês.
    assert.equal(leo.id, 'renda-2026-12');
    const merged = mergeSyncStates(
      { ...emptySyncState(), incomes: [leo] },
      { ...emptySyncState(), incomes: [julia] },
    );
    assert.equal(merged.incomes.length, 1);
    assert.equal(merged.incomes[0].incomeLeonardoBRL, 250);
    assert.equal(merged.incomes[0].incomeJuliaBRL, 150);
    // E o merge é comutativo neste caso (front × Worker convergem).
    const reverse = mergeSyncStates(
      { ...emptySyncState(), incomes: [julia] },
      { ...emptySyncState(), incomes: [leo] },
    );
    assert.deepEqual(reverse.incomes, merged.incomes);
  });

  it('limpar campo com null/"" propaga (não ressuscita o valor antigo)', () => {
    const vendor = createVendorItem(
      'v1',
      { name: 'Foto', contact: 'a@b.c', totalBRL: 16000, paidBRL: 4800, dueDate: '2028-07-19', status: 'fechado' },
      1000,
    );
    const cleared = editVendorItem(
      vendor,
      { name: 'Foto', contact: '', totalBRL: 16000, paidBRL: null, dueDate: null, status: 'fechado' },
      2000,
    );
    const merged = mergeSyncStates(
      { ...emptySyncState(), vendors: [cleared] },
      { ...emptySyncState(), vendors: [vendor] },
    );
    assert.equal(merged.vendors[0].contact, '');
    assert.equal(merged.vendors[0].paidBRL, null);
    assert.equal(merged.vendors[0].dueDate, null);
    assert.equal(merged.vendors[0].totalBRL, 16000);
  });

  it('tombstone de kind novo apaga e não ressuscita com cópia antiga', () => {
    const item = agenda();
    const cleared = { ...emptySyncState(), deleted: [{ id: 'a1', kind: 'agenda', deletedAt: 5000 }] };
    const old = { ...emptySyncState(), agenda: [item] };
    assert.deepEqual(mergeSyncStates(cleared, old).agenda, []);
    assert.deepEqual(mergeSyncStates(old, cleared).agenda, []);
    assert.equal(mergeSyncStates(old, cleared).deleted[0].kind, 'agenda');
  });

  it('estado antigo (só titles/roles/deleted) mescla sem perder nada', () => {
    const oldClient = {
      titles: [{ id: 't1', title: 'Duna', kind: 'filme', source: 'manual', wantedBy: [], status: 'quero', createdAt: 100 }],
      roles: [],
      deleted: [],
    };
    const merged = mergeSyncStates(oldClient, { ...emptySyncState(), agenda: [agenda()] });
    assert.equal(merged.titles.length, 1);
    assert.equal(merged.agenda.length, 1);
    assert.deepEqual(merged.market, []);
  });
});

describe('apagar tudo e import V2', () => {
  it('clearAll gera tombstone de todas as coleções, inclusive singleton e renda', () => {
    const state = {
      ...emptySyncState(),
      agenda: [agenda()],
      wedding: [{ id: 'casamento-data', date: '2028-08-19', createdAt: 100 }],
      incomes: [createIncomeItem({ month: '2026-12' }, 100)],
      market: [{ id: 'm1', title: 'Leite', quantity: '', note: '', status: 'para-comprar', createdAt: 100 }],
    };
    const cleared = clearAllState(state, 9000);
    assert.deepEqual(
      cleared.deleted.map((d) => d.kind).sort(),
      ['agenda', 'income', 'market', 'wedding'],
    );
    const merged = mergeSyncStates(cleared, state);
    assert.deepEqual(merged.agenda, []);
    assert.deepEqual(merged.wedding, []);
    assert.deepEqual(merged.incomes, []);
    assert.deepEqual(merged.market, []);
  });

  it('import v1 antigo continua importável; v2 traz os módulos', () => {
    const v1 = parseImport(
      JSON.stringify({
        titles: [{ id: 't1', title: 'Duna', kind: 'filme', source: 'manual', wantedBy: [], status: 'quero', createdAt: 100 }],
        roles: [],
        deleted: [],
      }),
    );
    assert.equal(v1.version, 1);
    const importedV1 = importIntoState(emptySyncState(), v1, 5000);
    assert.equal(importedV1.addedTitles, 1);

    const v2 = parseImport(
      JSON.stringify({ version: 2, ...emptySyncState(), agenda: [agenda()] }),
    );
    assert.equal(v2.version, 2);
    const importedV2 = importIntoState(emptySyncState(), v2, 5000);
    assert.equal(importedV2.added.agenda, 1);
    assert.equal(importedV2.state.agenda[0].title, 'Dentista');
  });

  it('import de versão futura é rejeitado sem importar metade', () => {
    assert.throws(
      () => parseImport(JSON.stringify({ version: 3, titles: [] })),
      ImportValidationError,
    );
  });

  it('tombstone vence import antigo também nas coleções novas', () => {
    const local = {
      ...emptySyncState(),
      deleted: [{ id: 'a1', kind: 'agenda', deletedAt: 5000 }],
    };
    const { state, added } = importIntoState(local, { agenda: [agenda()] }, 6000);
    assert.equal(added.agenda, 0);
    assert.deepEqual(state.agenda, []);
  });
});

describe('compatibilidade de leitura', () => {
  it('localStorage antigo carrega com coleções novas vazias', () => {
    const raw = JSON.stringify({
      titles: [{ id: 't1', title: 'Duna', kind: 'filme', source: 'manual', wantedBy: [], status: 'quero', createdAt: 100 }],
      roles: [],
      deleted: [{ id: 'x', kind: 'title', deletedAt: 5 }],
    });
    const state = parseStoredState(raw);
    assert.equal(state.titles.length, 1);
    assert.deepEqual(state.agenda, []);
    assert.deepEqual(state.wedding, []);
  });

  it('resposta de Worker antigo (sem coleções novas) vira V2 completo', () => {
    const state = parseSyncState({ titles: [], roles: [], deleted: [] });
    assert.deepEqual(state, emptySyncState());
  });

  it('item inválido de módulo novo cai sozinho; singleton e renda validam id', () => {
    const state = parseSyncState({
      agenda: [agenda(), { id: 'bad', title: '', date: '2026-02-30', type: 'compromisso', createdAt: 1 }],
      wedding: [
        { id: 'outro-id', date: '2028-08-19', createdAt: 1 },
        { id: 'casamento-data', date: '2028-08-19', createdAt: 1 },
      ],
      incomes: [
        { id: 'renda-2026-13', month: '2026-13', createdAt: 1 },
        { id: 'id-errado', month: '2026-12', createdAt: 1 },
        { id: 'renda-2026-12', month: '2026-12', incomeJuliaBRL: -5, createdAt: 1 },
      ],
      wishes: [
        { id: 'w1', title: 'Livro', who: 'julia', priceBRL: 50, link: 'javascript:alert(1)', status: 'quero', createdAt: 1 },
      ],
      deleted: [{ id: 'a9', kind: 'agenda', deletedAt: 10 }],
    });
    assert.equal(state.agenda.length, 1);
    assert.deepEqual(state.wedding.map((w) => w.id), ['casamento-data']);
    assert.deepEqual(state.incomes, []);
    assert.deepEqual(state.wishes, []);
    assert.equal(state.deleted[0].kind, 'agenda');
  });

  it('hasLocalData enxerga módulos novos', () => {
    assert.equal(hasLocalData(emptySyncState()), false);
    assert.equal(hasLocalData({ ...emptySyncState(), agenda: [agenda()] }), true);
  });
});

describe('agregados novos', () => {
  it('editar carimba só o campo que mudou', () => {
    const item = agenda();
    const edited = editAgendaItem(
      item,
      { title: 'Dentista', date: '2026-12-24', time: '11:00', type: 'compromisso' },
      2000,
    );
    assert.equal(edited.fieldAt.time, 2000);
    assert.equal(edited.fieldAt.title, 1000);
    assert.equal(edited.updatedAt, 2000);
    const noop = editAgendaItem(
      item,
      { title: 'Dentista', date: '2026-12-24', time: '10:00', type: 'compromisso' },
      3000,
    );
    assert.equal(noop, item);
  });

  it('validações do agregado: título, data real, hora, valores negativos', () => {
    assert.throws(() => createAgendaItem('x', { title: ' ', date: '2026-12-24', type: 'compromisso' }, 1));
    assert.throws(() => createAgendaItem('x', { title: 'A', date: '2026-02-30', type: 'compromisso' }, 1));
    assert.throws(
      () => createAgendaItem('x', { title: 'A', date: '2026-12-24', time: '25:00', type: 'compromisso' }, 1),
    );
    assert.throws(() => createVendorItem('x', { name: 'F', totalBRL: -1, status: 'cotando' }, 1));
  });

  it('resumo e prazos do casamento: só fechados, vencido marcado', () => {
    const vendors = [
      createVendorItem('v1', { name: 'Foto', totalBRL: 16000, paidBRL: 4800, dueDate: '2026-12-07', status: 'fechado' }, 1000),
      createVendorItem('v2', { name: 'DJ', totalBRL: 11970, paidBRL: 5985, dueDate: '2028-07-01', status: 'fechado' }, 1000),
      createVendorItem('v3', { name: 'Buffet', totalBRL: 30000, status: 'cotando' }, 1000),
    ];
    assert.deepEqual(weddingSummary(vendors), {
      totalBRL: 27970,
      paidBRL: 10785,
      remainingBRL: 17185,
    });
    const deadlines = vendorDeadlines(vendors, '2026-12-21');
    assert.deepEqual(deadlines.map((d) => d.vendor.id), ['v1', 'v2']);
    assert.equal(deadlines[0].overdue, true);
    assert.equal(deadlines[1].overdue, false);
  });

  it('contagem do casamento só em dias', () => {
    assert.equal(weddingDaysRemaining('2028-08-19', '2028-08-19'), 0);
    assert.equal(weddingDaysRemaining('2028-08-19', '2028-08-18'), 1);
    assert.equal(weddingDaysRemaining('2028-08-19', '2028-08-20'), -1);
  });
});
