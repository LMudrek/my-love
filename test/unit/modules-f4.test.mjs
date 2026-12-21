// Módulos F4 (Viagens, Desejos, Mercado): casos de uso, avanço de
// estado, ordenação, validações e concluir compra com tombstones.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTrip,
  advanceTripStatus,
  editTrip,
  removeTrip,
} from '../../out-tsc/tests/application/modules/trips-use-cases.js';
import {
  addWish,
  advanceWishStatus,
  removeWish,
} from '../../out-tsc/tests/application/modules/wishes-use-cases.js';
import {
  addMarketItem,
  advanceMarketStatus,
  completePurchase,
  removeMarketItem,
} from '../../out-tsc/tests/application/modules/market-use-cases.js';
import { sortTrips, visitedCountries } from '../../out-tsc/tests/domain/modules/trips.js';
import { isValidLink, sortWishes } from '../../out-tsc/tests/domain/modules/wishes.js';
import { sortMarket } from '../../out-tsc/tests/domain/modules/market.js';
import { homeSummary } from '../../out-tsc/tests/domain/modules/home.js';
import { emptySyncState, mergeSyncStates } from '../../out-tsc/tests/domain/sync/merge.js';
import { clearAllState, importIntoState } from '../../out-tsc/tests/domain/sync/tombstones.js';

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

describe('viagens (F4)', () => {
  it('CRUD + avanço desejada→planejada→feita→desejada, apagar com tombstone', () => {
    const f = fakeDeps();
    const trip = addTrip(f.deps, {
      destination: 'Foz do Iguaçu',
      country: 'Brasil',
      date: '2026-12-29',
      budgetBRL: 5000,
      status: 'desejada',
    });
    advanceTripStatus(f.deps, trip.id);
    assert.equal(f.state.trips[0].status, 'planejada');
    advanceTripStatus(f.deps, trip.id);
    assert.equal(f.state.trips[0].status, 'feita');
    assert.deepEqual(visitedCountries(f.state.trips), ['Brasil']);
    advanceTripStatus(f.deps, trip.id);
    assert.equal(f.state.trips[0].status, 'desejada');
    editTrip(f.deps, trip.id, { ...trip, destination: 'Foz', status: 'planejada' });
    assert.equal(f.state.trips[0].destination, 'Foz');
    removeTrip(f.deps, trip.id);
    assert.deepEqual(f.state.trips, []);
    assert.deepEqual(f.state.deleted, [{ id: trip.id, kind: 'trip', deletedAt: 5000 }]);
  });

  it('validação: destino obrigatório, data real, orçamento não-negativo', () => {
    const f = fakeDeps();
    assert.throws(() => addTrip(f.deps, { destination: '  ', status: 'desejada' }));
    assert.throws(() =>
      addTrip(f.deps, { destination: 'X', date: '2026-02-30', status: 'desejada' }),
    );
    assert.throws(() =>
      addTrip(f.deps, { destination: 'X', budgetBRL: -1, status: 'desejada' }),
    );
    assert.deepEqual(f.state.trips, []);
  });

  it('ordenação por estado, data (sem data por último) e destino', () => {
    const mk = (destination, date, status) => ({ destination, date, status });
    const sorted = sortTrips([
      mk('B', null, 'desejada'),
      mk('A', '2027-01-01', 'feita'),
      mk('C', '2026-12-01', 'desejada'),
      mk('D', null, 'planejada'),
    ]);
    assert.deepEqual(
      sorted.map((t) => t.destination),
      ['C', 'B', 'D', 'A'],
    );
  });
});

describe('desejos (F4)', () => {
  it('CRUD + avanço quero→adquirido→quero, apagar com tombstone', () => {
    const f = fakeDeps();
    const wish = addWish(f.deps, {
      title: 'Kindle',
      who: 'julia',
      priceBRL: 600,
      link: 'https://example.com/kindle',
      status: 'quero',
    });
    advanceWishStatus(f.deps, wish.id);
    assert.equal(f.state.wishes[0].status, 'adquirido');
    advanceWishStatus(f.deps, wish.id);
    assert.equal(f.state.wishes[0].status, 'quero');
    removeWish(f.deps, wish.id);
    assert.deepEqual(f.state.deleted, [{ id: wish.id, kind: 'wish', deletedAt: 5000 }]);
  });

  it('validação: título, preço não-negativo e link só http/https', () => {
    const f = fakeDeps();
    assert.throws(() => addWish(f.deps, { title: '', who: 'casal', status: 'quero' }));
    assert.throws(() =>
      addWish(f.deps, { title: 'X', who: 'casal', priceBRL: -5, status: 'quero' }),
    );
    assert.throws(() =>
      addWish(f.deps, { title: 'X', who: 'casal', link: 'javascript:alert(1)', status: 'quero' }),
    );
    assert.equal(isValidLink(''), true);
    assert.equal(isValidLink('http://example.com'), true);
    assert.equal(isValidLink('ftp://example.com'), false);
    assert.equal(isValidLink('example.com'), false);
  });

  it('ordenação: quero antes de adquirido, por título', () => {
    const sorted = sortWishes([
      { title: 'Zebra', status: 'quero' },
      { title: 'Abajur', status: 'adquirido' },
      { title: 'Bicicleta', status: 'quero' },
    ]);
    assert.deepEqual(
      sorted.map((w) => w.title),
      ['Bicicleta', 'Zebra', 'Abajur'],
    );
  });
});

describe('mercado (F4)', () => {
  it('concluir compra apaga só o carrinho, com tombstones que vencem merge', () => {
    const f = fakeDeps();
    const cafe = addMarketItem(f.deps, { title: 'Café', quantity: '2 pacotes', status: 'para-comprar' });
    const leite = addMarketItem(f.deps, { title: 'Leite', status: 'para-comprar' });
    addMarketItem(f.deps, { title: 'Arroz', status: 'para-comprar' });
    advanceMarketStatus(f.deps, cafe.id);
    advanceMarketStatus(f.deps, leite.id);
    assert.equal(f.state.market.filter((i) => i.status === 'no-carrinho').length, 2);

    const before = structuredClone(f.state);
    assert.equal(completePurchase(f.deps), 2);
    assert.deepEqual(
      f.state.market.map((i) => i.title),
      ['Arroz'],
    );
    assert.deepEqual(
      f.state.deleted.map((d) => [d.id, d.kind]).sort(),
      [
        [cafe.id, 'market'],
        [leite.id, 'market'],
      ].sort(),
    );
    // O outro aparelho ainda tem os itens: o merge não ressuscita.
    const merged = mergeSyncStates(f.state, before);
    assert.deepEqual(
      merged.market.map((i) => i.title),
      ['Arroz'],
    );
    // Concluir de novo sem carrinho não apaga nada.
    assert.equal(completePurchase(f.deps), 0);
    assert.equal(f.state.market.length, 1);
  });

  it('validação e ordenação; apagar um item gera tombstone', () => {
    const f = fakeDeps();
    assert.throws(() => addMarketItem(f.deps, { title: ' ', status: 'para-comprar' }));
    const item = addMarketItem(f.deps, { title: 'Pão', status: 'no-carrinho' });
    removeMarketItem(f.deps, item.id);
    assert.deepEqual(f.state.deleted, [{ id: item.id, kind: 'market', deletedAt: 5000 }]);
    const sorted = sortMarket([
      { title: 'Z', status: 'no-carrinho' },
      { title: 'A', status: 'para-comprar' },
    ]);
    assert.deepEqual(
      sorted.map((i) => i.title),
      ['A', 'Z'],
    );
  });
});

describe('início + export/import/apagar tudo com módulos F4', () => {
  it('resumo conta desejos quero e mercado para comprar', () => {
    const summary = homeSummary(
      {
        titles: [],
        roles: [],
        agenda: [],
        wedding: [],
        trips: [],
        wishes: [
          { id: 'w1', title: 'A', who: 'casal', priceBRL: null, link: '', status: 'quero', createdAt: 1 },
          { id: 'w2', title: 'B', who: 'julia', priceBRL: null, link: '', status: 'adquirido', createdAt: 1 },
        ],
        market: [
          { id: 'm1', title: 'Café', quantity: '', note: '', status: 'para-comprar', createdAt: 1 },
          { id: 'm2', title: 'Leite', quantity: '', note: '', status: 'no-carrinho', createdAt: 1 },
        ],
      },
      '2026-12-21',
    );
    assert.equal(summary.wishesQuero, 1);
    assert.equal(summary.marketToBuy, 1);
  });

  it('export v2 → import traz viagens/desejos/mercado; apagar tudo propaga', () => {
    const f = fakeDeps();
    addTrip(f.deps, { destination: 'Lisboa', country: 'Portugal', status: 'feita' });
    addWish(f.deps, { title: 'Kindle', who: 'julia', status: 'quero' });
    addMarketItem(f.deps, { title: 'Café', status: 'para-comprar' });
    const exported = { version: 2, ...structuredClone(f.state) };

    const imported = importIntoState(emptySyncState(), exported, 9000);
    assert.equal(imported.state.trips.length, 1);
    assert.equal(imported.state.wishes.length, 1);
    assert.equal(imported.state.market.length, 1);
    assert.equal(imported.addedTotal, 3);

    const cleared = clearAllState(f.state, 9999);
    assert.deepEqual(cleared.trips, []);
    assert.deepEqual(
      cleared.deleted.map((d) => d.kind).sort(),
      ['market', 'trip', 'wish'],
    );
    const merged = mergeSyncStates(cleared, f.state);
    assert.deepEqual(merged.trips, []);
    assert.deepEqual(merged.wishes, []);
    assert.deepEqual(merged.market, []);
  });
});
