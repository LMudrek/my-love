// Módulos Agenda + Casamento (F3 PR-B): derivações do calendário,
// aniversário recorrente, próximos compromissos e casos de uso.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addAgenda,
  editAgenda,
  removeAgenda,
} from '../../out-tsc/tests/application/modules/agenda-use-cases.js';
import {
  addVendor,
  advanceVendorStatus,
  setWeddingDate,
} from '../../out-tsc/tests/application/modules/wedding-use-cases.js';
import {
  calendarGrid,
  countNextThreeWeeks,
  createAgendaItem,
  eventsInMonth,
  nextBirthday,
  upcomingEvents,
} from '../../out-tsc/tests/domain/modules/agenda.js';
import { emptySyncState } from '../../out-tsc/tests/domain/sync/merge.js';

function agenda(id, data, now = 1000) {
  return createAgendaItem(id, data, now);
}

function fakeDeps() {
  let state = emptySyncState();
  let id = 0;
  return {
    deps: {
      state: { get: () => state, set: (s) => (state = s) },
      clock: { now: () => 5000 },
      ids: { newId: () => `id-${++id}` },
    },
    get state() {
      return state;
    },
  };
}

describe('agenda: derivações', () => {
  const items = [
    agenda('a1', { title: 'Dentista', date: '2026-12-24', time: '10:00', type: 'compromisso' }),
    agenda('a2', { title: 'Aniversário da Júlia', date: '1995-12-25', type: 'aniversario' }),
    agenda('a3', { title: 'Prova do vestido', date: '2027-01-10', type: 'casamento' }),
  ];
  const trips = [
    { id: 't1', destination: 'Foz do Iguaçu', country: 'Brasil', date: '2026-12-29' },
    { id: 't2', destination: 'Sem data', country: '', date: null },
  ];

  it('eventos do mês: compromisso, aniversário por mês-dia e viagem com data', () => {
    const events = eventsInMonth(items, trips, 2026, 12);
    assert.deepEqual(
      events.map((e) => [e.date, e.title]),
      [
        ['2026-12-24', 'Dentista'],
        ['2026-12-25', 'Aniversário da Júlia'],
        ['2026-12-29', 'Foz do Iguaçu, Brasil'],
      ],
    );
    // Aniversário aparece também no ano seguinte, sem duplicar item.
    assert.equal(eventsInMonth(items, trips, 2027, 12)[0].date, '2027-12-25');
    assert.deepEqual(eventsInMonth(items, trips, 2026, 11), []);
  });

  it('aniversário 29/02 cai em 28/02 em ano não-bissexto e rola p/ próxima ocorrência', () => {
    assert.equal(nextBirthday('1996-02-29', '2027-01-01'), '2027-02-28');
    assert.equal(nextBirthday('1996-02-29', '2028-01-01'), '2028-02-29');
    assert.equal(nextBirthday('1995-12-25', '2026-12-26'), '2027-12-25');
    assert.equal(nextBirthday('1995-12-25', '2026-12-25'), '2026-12-25');
  });

  it('próximos compromissos ordenados, passado fora, limite respeitado', () => {
    const upcoming = upcomingEvents(items, trips, '2026-12-21', 3);
    assert.deepEqual(
      upcoming.map((e) => e.title),
      ['Dentista', 'Aniversário da Júlia', 'Foz do Iguaçu, Brasil'],
    );
    // 21/12 + 21 dias = 11/01: inclui também a prova do vestido (10/01).
    assert.equal(countNextThreeWeeks(items, trips, '2026-12-21'), 4);
    assert.equal(countNextThreeWeeks(items, trips, '2026-12-01'), 0);
  });

  it('grade do calendário: semanas de domingo, hoje e evento marcados', () => {
    const grid = calendarGrid(2026, 12, '2026-12-21', new Set(['2026-12-24']));
    assert.ok(grid.every((week) => week.length === 7));
    const flat = grid.flat();
    assert.equal(flat.find((d) => d.date === '2026-12-21').isToday, true);
    assert.equal(flat.find((d) => d.date === '2026-12-24').hasEvent, true);
    assert.equal(flat.filter((d) => d.inMonth).length, 31);
  });
});

describe('casos de uso agenda/casamento', () => {
  it('agenda: adicionar, editar e apagar com tombstone', () => {
    const f = fakeDeps();
    const item = addAgenda(f.deps, { title: 'Dentista', date: '2026-12-24', type: 'compromisso' });
    assert.equal(f.state.agenda.length, 1);
    editAgenda(f.deps, item.id, { title: 'Dentista', date: '2026-12-26', type: 'compromisso' });
    assert.equal(f.state.agenda[0].date, '2026-12-26');
    removeAgenda(f.deps, item.id);
    assert.deepEqual(f.state.agenda, []);
    assert.deepEqual(f.state.deleted, [{ id: item.id, kind: 'agenda', deletedAt: 5000 }]);
  });

  it('casamento: data singleton edita no mesmo item; fornecedor avança estado', () => {
    const f = fakeDeps();
    setWeddingDate(f.deps, '2028-08-19');
    setWeddingDate(f.deps, '2028-09-02');
    assert.equal(f.state.wedding.length, 1);
    assert.equal(f.state.wedding[0].id, 'casamento-data');
    assert.equal(f.state.wedding[0].date, '2028-09-02');

    const vendor = addVendor(f.deps, { name: 'Foto', totalBRL: 16000, status: 'cotando' });
    advanceVendorStatus(f.deps, vendor.id);
    assert.equal(f.state.vendors[0].status, 'fechado');
    assert.equal(f.state.vendors[0].totalBRL, 16000);
    advanceVendorStatus(f.deps, vendor.id);
    assert.equal(f.state.vendors[0].status, 'cotando');
  });
});

import { formatTodayLong, homeSummary } from '../../out-tsc/tests/domain/modules/home.js';

describe('início: resumo derivado', () => {
  it('contagens por módulo, países de viagens feitas e próximos 3', () => {
    const summary = homeSummary(
      {
        titles: [
          { id: 't1', title: 'A', kind: 'filme', source: 'manual', wantedBy: ['leonardo', 'julia'], status: 'quero', createdAt: 1 },
          { id: 't2', title: 'B', kind: 'serie', source: 'manual', wantedBy: [], status: 'assistindo', createdAt: 1 },
          { id: 't3', title: 'C', kind: 'filme', source: 'manual', wantedBy: ['julia'], status: 'quero', createdAt: 1 },
          { id: 't4', title: 'D', kind: 'filme', source: 'manual', wantedBy: ['leonardo', 'julia'], status: 'assistido', createdAt: 1 },
        ],
        roles: [
          { id: 'r1', title: 'Jantar', type: 'jantar', wantedBy: [], status: 'ideia', createdAt: 1 },
          { id: 'r2', title: 'Cinema', type: 'cinema', wantedBy: [], status: 'feito', createdAt: 1 },
        ],
        agenda: [
          agenda('a1', { title: 'Dentista', date: '2026-12-24', type: 'compromisso' }),
          agenda('a2', { title: 'Aniversário', date: '1995-12-25', type: 'aniversario' }),
        ],
        wedding: [],
        trips: [
          { id: 'v1', destination: 'Lisboa', country: 'Portugal', date: '2025-05-01', budgetBRL: null, status: 'feita', createdAt: 1 },
          { id: 'v2', destination: 'Porto', country: ' portugal ', date: '2025-05-03', budgetBRL: null, status: 'feita', createdAt: 1 },
          { id: 'v3', destination: 'Foz', country: 'Brasil', date: '2026-12-29', budgetBRL: null, status: 'planejada', createdAt: 1 },
        ],
        wishes: [
          { id: 'w1', title: 'Livro', who: 'julia', priceBRL: null, link: '', status: 'quero', createdAt: 1 },
        ],
      },
      '2026-12-21',
    );
    assert.equal(summary.agendaNextThreeWeeks, 3); // dentista + aniversário + viagem
    assert.equal(summary.weddingDate, '2028-08-19'); // padrão sem config
    assert.ok(summary.weddingDays > 0);
    assert.equal(summary.roleIdeas, 1);
    assert.equal(summary.togetherUnwatched, 2); // ver juntos + assistindo
    assert.equal(summary.wishesQuero, 1);
    assert.deepEqual(summary.visitedCountries, ['Portugal']);
    assert.deepEqual(
      summary.upcoming.map((e) => e.title),
      ['Dentista', 'Aniversário', 'Foz, Brasil'],
    );
  });

  it('vazio não quebra: zeros, nenhum país, nenhum compromisso', () => {
    const summary = homeSummary(
      { titles: [], roles: [], agenda: [], wedding: [], trips: [], wishes: [] },
      '2026-12-21',
    );
    assert.equal(summary.agendaNextThreeWeeks, 0);
    assert.deepEqual(summary.visitedCountries, []);
    assert.deepEqual(summary.upcoming, []);
  });

  it('data de hoje por extenso com dia da semana certo', () => {
    // 21/12/2026 é segunda-feira (conferido via date -d).
    assert.equal(formatTodayLong('2026-12-21'), 'segunda-feira, 21 de dezembro de 2026');
  });
});
