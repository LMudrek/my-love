// Classificação de erro do fluxo de join (REQ-09, H3).
// O estágio decide a mensagem: falha no join em si → "central não
// encontrada"; falha no pull/push DEPOIS do join OK → erro de sync com
// a sessão mantida.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpError,
  classifyJoinFailure,
  getHttpStatus,
} from '../../out-tsc/tests/domain/sync/join-flow.js';

describe('getHttpStatus', () => {
  it('HttpError devolve o status', () => {
    assert.equal(getHttpStatus(new HttpError(404)), 404);
  });
  it('objeto com status numérico devolve o status', () => {
    assert.equal(getHttpStatus({ status: 429 }), 429);
  });
  it('Error comum não tem status', () => {
    assert.equal(getHttpStatus(new Error('x')), undefined);
  });
});

describe('classifyJoinFailure — estágio join', () => {
  it('404 → "não encontrei essa central", sem sessão', () => {
    const f = classifyJoinFailure('join', new HttpError(404));
    assert.equal(f.kind, 'not-found');
    assert.match(f.message, /Não encontrei essa central/);
    assert.equal(f.keepSession, false);
  });
  it('429 → muitas tentativas, sem sessão', () => {
    const f = classifyJoinFailure('join', new HttpError(429));
    assert.equal(f.kind, 'rate-limited');
    assert.match(f.message, /Muitas tentativas/);
    assert.equal(f.keepSession, false);
  });
  it('500 → erro do servidor, sem sessão', () => {
    const f = classifyJoinFailure('join', new HttpError(500));
    assert.equal(f.kind, 'server');
    assert.match(f.message, /servidor/);
    assert.equal(f.keepSession, false);
  });
  it('AbortError (timeout de 8 s) → timeout, sem sessão', () => {
    const err = new Error('aborted');
    err.name = 'AbortError';
    const f = classifyJoinFailure('join', err);
    assert.equal(f.kind, 'timeout');
    assert.match(f.message, /demorou/);
    assert.equal(f.keepSession, false);
  });
  it('TypeError do fetch (offline) → offline, sem sessão', () => {
    const f = classifyJoinFailure('join', new TypeError('Failed to fetch'));
    assert.equal(f.kind, 'offline');
    assert.match(f.message, /Sem conexão/);
    assert.equal(f.keepSession, false);
  });
  it('erro desconhecido → mensagem genérica, sem sessão', () => {
    const f = classifyJoinFailure('join', new Error('boom'));
    assert.equal(f.kind, 'unknown');
    assert.equal(f.keepSession, false);
  });
});

describe('classifyJoinFailure — estágio sync (join já deu certo)', () => {
  it('falha no pull após join OK → erro de sync, sessão mantida, nunca "não encontrei"', () => {
    const f = classifyJoinFailure('sync', new HttpError(500));
    assert.equal(f.kind, 'sync-failed');
    assert.equal(f.keepSession, true);
    assert.doesNotMatch(f.message, /não encontrei essa central/);
    assert.match(f.message, /sincronização falhou/);
  });
  it('até um 404 no sync continua sendo erro de sync (o estágio vence o status)', () => {
    const f = classifyJoinFailure('sync', new HttpError(404));
    assert.equal(f.kind, 'sync-failed');
    assert.equal(f.keepSession, true);
  });
  it('offline no sync → erro de sync com dica de conexão, sessão mantida', () => {
    const f = classifyJoinFailure('sync', new TypeError('Failed to fetch'));
    assert.equal(f.kind, 'sync-failed');
    assert.equal(f.keepSession, true);
    assert.match(f.message, /sem conexão/);
  });
});
