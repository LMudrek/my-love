// Clamp de carimbo futuro e auto-cura de tombstones (lote corretivo
// pré-merge do MCP): sanitização do Worker nunca aceita carimbo além
// de now+skew, e o teto de tombstones poda os mais antigos em vez de
// travar o sync.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DELETED,
  MAX_FUTURE_SKEW_MS,
  SANITIZERS,
  capTombstones,
  clampFutureStamp,
  sanitizeDeleted,
} from '../../worker/src/validation.ts';

const FUTURE = Date.UTC(9999, 0, 1);

describe('clamp de carimbos futuros', () => {
  it('clampFutureStamp limita a now+skew e preserva passado', () => {
    const now = 1_700_000_000_000;
    assert.equal(clampFutureStamp(FUTURE, now), now + MAX_FUTURE_SKEW_MS);
    assert.ok(MAX_FUTURE_SKEW_MS <= 15 * 60 * 1000, 'skew dentro do teto de 15 min');
    assert.equal(clampFutureStamp(now - 1000, now), now - 1000);
    assert.equal(clampFutureStamp(now + 1000, now), now + 1000);
  });

  it('deletedAt futuro é clampado na sanitização do tombstone', () => {
    const before = Date.now();
    const clean = sanitizeDeleted({ id: 'x', kind: 'market', deletedAt: FUTURE });
    assert.ok(clean.deletedAt <= before + MAX_FUTURE_SKEW_MS + 1000);
    assert.ok(clean.deletedAt > before);
  });

  it('createdAt/updatedAt/fieldAt futuros são clampados no item', () => {
    const before = Date.now();
    const clean = SANITIZERS.vendors({
      id: 'v1',
      createdAt: FUTURE,
      updatedAt: FUTURE,
      fieldAt: { name: FUTURE, totalBRL: before - 5000 },
      name: 'Foto',
      service: '',
      contact: '',
      totalBRL: 100,
      paidBRL: null,
      paidByLeonardoBRL: null,
      paidByJuliaBRL: null,
      estimatedBRL: null,
      dueDate: null,
      notes: '',
      status: 'fechado',
    });
    const ceiling = before + MAX_FUTURE_SKEW_MS + 1000;
    assert.ok(clean.createdAt <= ceiling);
    assert.ok(clean.updatedAt <= ceiling);
    assert.ok(clean.fieldAt.name <= ceiling);
    assert.equal(clean.fieldAt.totalBRL, before - 5000);
  });

  it('wantedAt futuro é clampado em títulos', () => {
    const before = Date.now();
    const clean = SANITIZERS.titles({
      id: 't1',
      createdAt: before,
      updatedAt: FUTURE,
      title: 'Duna',
      wantedBy: ['leonardo'],
      wantedAt: { leonardo: FUTURE, julia: before - 1000 },
    });
    const ceiling = before + MAX_FUTURE_SKEW_MS + 1000;
    assert.ok(clean.updatedAt <= ceiling);
    assert.ok(clean.wantedAt.leonardo <= ceiling);
    assert.equal(clean.wantedAt.julia, before - 1000);
  });
});

describe('auto-cura de tombstones (capTombstones)', () => {
  it('acima do teto mantém só os mais recentes, em ordem crescente', () => {
    const deleted = Array.from({ length: MAX_DELETED + 500 }, (_, i) => ({
      id: `tomb-${i}`,
      kind: 'market',
      deletedAt: 1_000_000 + i,
    }));
    const capped = capTombstones(deleted);
    assert.equal(capped.length, MAX_DELETED);
    assert.equal(capped[0].id, 'tomb-500');
    assert.equal(capped[capped.length - 1].id, `tomb-${MAX_DELETED + 499}`);
    for (let i = 1; i < capped.length; i++) {
      assert.ok(capped[i].deletedAt > capped[i - 1].deletedAt);
    }
  });

  it('abaixo do teto não poda nada e ordena deterministicamente', () => {
    const capped = capTombstones([
      { id: 'b', kind: 'market', deletedAt: 200 },
      { id: 'a', kind: 'market', deletedAt: 100 },
      { id: 'c', kind: 'agenda', deletedAt: 100 },
    ]);
    assert.deepEqual(capped.map((d) => d.id), ['c', 'a', 'b']);
  });
});
