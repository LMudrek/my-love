// Domínio puro extraído na F1 hexagonal (T5–T9): invariantes dos
// agregados Title/Role e validação de forma na borda. Os testes de
// merge/join/matching existentes foram re-apontados para domain/*;
// aqui ficam os casos novos que a extração tornou testáveis.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  markTitleWanted,
  rateTitle,
  setTitleWhereToWatch,
  toggleTitleWanted,
  unmarkTitleWanted,
} from '../../out-tsc/tests/domain/catalog/title.js';
import {
  markRoleWanted,
  setRoleStatus,
  toggleRoleWanted,
} from '../../out-tsc/tests/domain/catalog/role.js';
import {
  ImportValidationError,
  parseImport,
  parseSession,
  parseStoredState,
} from '../../out-tsc/tests/domain/sync/validation.js';

const title = (partial = {}) => ({
  id: 't1',
  title: 'Filme',
  kind: 'filme',
  source: 'manual',
  wantedBy: [],
  status: 'quero',
  createdAt: 1,
  ...partial,
});
const role = (partial = {}) => ({
  id: 'r1',
  title: 'Jantar',
  type: 'jantar',
  wantedBy: [],
  status: 'ideia',
  createdAt: 1,
  ...partial,
});

describe('agregado Title (T6)', () => {
  it('mark é idempotente no carimbo; unmark idem', () => {
    const marked = markTitleWanted(title(), 'leonardo', 100);
    assert.deepEqual(marked.wantedBy, ['leonardo']);
    assert.equal(marked.wantedAt.leonardo, 100);
    assert.equal(markTitleWanted(marked, 'leonardo', 200), marked);
    const unmarked = unmarkTitleWanted(marked, 'leonardo', 300);
    assert.deepEqual(unmarked.wantedBy, []);
    assert.equal(unmarked.wantedAt.leonardo, 300);
    assert.equal(unmarkTitleWanted(unmarked, 'leonardo', 400), unmarked);
  });

  it('toggle carimba a decisão dos dois lados', () => {
    const on = toggleTitleWanted(title(), 'julia', 100);
    const off = toggleTitleWanted(on, 'julia', 200);
    assert.deepEqual(off.wantedBy, []);
    assert.equal(off.wantedAt.julia, 200);
  });

  it('nota só 1–5 inteiro e só com status assistido', () => {
    const watched = title({ status: 'assistido' });
    assert.equal(rateTitle(watched, 'julia', 5).ratingJulia, 5);
    assert.throws(() => rateTitle(watched, 'julia', 0), RangeError);
    assert.throws(() => rateTitle(watched, 'julia', 6), RangeError);
    assert.throws(() => rateTitle(watched, 'julia', 3.5), RangeError);
    assert.throws(() => rateTitle(title(), 'leonardo', 4), /assistido/);
  });

  it('limpar onde assistir grava string vazia (propaga no merge)', () => {
    const cleared = setTitleWhereToWatch(title({ whereToWatch: 'Netflix' }), '  ');
    assert.equal(cleared.whereToWatch, '');
    assert.ok(JSON.stringify(cleared).includes('"whereToWatch":""'));
  });
});

describe('agregado Role (T6)', () => {
  it('mark/toggle/status sem mutar o original', () => {
    const original = role();
    const marked = markRoleWanted(original, 'julia', 100);
    assert.deepEqual(original.wantedBy, []);
    assert.deepEqual(marked.wantedBy, ['julia']);
    assert.deepEqual(toggleRoleWanted(marked, 'julia', 200).wantedBy, []);
    assert.equal(setRoleStatus(marked, 'feito').status, 'feito');
  });
});

describe('validação na borda (T9)', () => {
  it('estado corrompido vira vazio; item inválido cai sozinho', () => {
    assert.deepEqual(parseStoredState('não é json'), { titles: [], roles: [], agenda: [], wedding: [], vendors: [], trips: [], incomes: [], expenses: [], wishes: [], market: [], deleted: [] });
    assert.deepEqual(parseStoredState(null), { titles: [], roles: [], agenda: [], wedding: [], vendors: [], trips: [], incomes: [], expenses: [], wishes: [], market: [], deleted: [] });
    const state = parseStoredState(
      JSON.stringify({
        titles: [title(), { id: 'x', title: 'Ruim', kind: 'livro' }, 'lixo'],
        roles: [role({ type: 'festa' })],
        deleted: [{ id: 't9', kind: 'title', deletedAt: 5 }, { id: 't8', kind: 'outro', deletedAt: 5 }],
      }),
    );
    assert.equal(state.titles.length, 1);
    assert.equal(state.roles.length, 0);
    assert.deepEqual(state.deleted, [{ id: 't9', kind: 'title', deletedAt: 5 }]);
  });

  it('campo fora da allowlist é descartado (espelha o Worker)', () => {
    const state = parseStoredState(
      JSON.stringify({ titles: [{ ...title(), segredo: 'não vai', ratingJulia: 9 }] }),
    );
    assert.ok(!('segredo' in state.titles[0]));
    assert.ok(!('ratingJulia' in state.titles[0]));
  });

  it('sessão corrompida ou incompleta vira null', () => {
    assert.equal(parseSession('lixo'), null);
    assert.equal(parseSession(JSON.stringify({ coupleId: 'c' })), null);
    assert.deepEqual(
      parseSession(
        JSON.stringify({ coupleId: 'c', memberToken: 't', person: 'julia', code: 'ABCD2345' }),
      ),
      { coupleId: 'c', memberToken: 't', person: 'julia', code: 'ABCD2345' },
    );
  });

  it('import rejeita JSON inválido, forma errada e excesso de itens', () => {
    assert.throws(() => parseImport('lixo'), ImportValidationError);
    assert.throws(() => parseImport(JSON.stringify({ titles: {} })), ImportValidationError);
    const many = JSON.stringify({
      titles: Array.from({ length: 3501 }, (_, i) => title({ id: `t${i}` })),
    });
    assert.throws(() => parseImport(many), ImportValidationError);
    const ok = parseImport(JSON.stringify({ titles: [title()], roles: [], deleted: [] }));
    assert.equal(ok.titles.length, 1);
  });
});
