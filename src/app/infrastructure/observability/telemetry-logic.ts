/**
 * Lógica pura da telemetria do front (REQ-OBS-05). Sem Angular, sem DOM:
 * sanitização de mensagem e buffer limitado, testáveis com node:test.
 *
 * Privacidade: evento de telemetria NUNCA carrega dado do casal (título,
 * código de convite, token). Só tipo, mensagem genérica truncada,
 * correlation id e instante.
 */

import type { ClientEventType } from '../../domain/ports/telemetry.port';

export type { ClientEventType };

export interface ClientEvent {
  type: ClientEventType;
  message: string;
  correlationId?: string;
  at: number;
}

export const MAX_BUFFER_EVENTS = 50;
export const MAX_BATCH_EVENTS = 20;
const MAX_MESSAGE = 200;

/**
 * Mensagem segura para telemetria: uma linha, truncada, sem Bearer
 * token nem sequência longa que pareça segredo/código.
 */
export function sanitizeClientMessage(message: string): string {
  return message
    .replace(/Bearer\s+\S+/gi, 'Bearer [redigido]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[redigido]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_MESSAGE);
}

export function makeClientEvent(
  type: ClientEventType,
  message: string,
  at: number,
  correlationId?: string,
): ClientEvent {
  const event: ClientEvent = { type, message: sanitizeClientMessage(message), at };
  if (correlationId) event.correlationId = correlationId;
  return event;
}

/** Acrescenta ao buffer mantendo só os últimos MAX_BUFFER_EVENTS. */
export function appendToBuffer(buffer: ClientEvent[], event: ClientEvent): ClientEvent[] {
  const next = [...buffer, event];
  return next.length > MAX_BUFFER_EVENTS ? next.slice(next.length - MAX_BUFFER_EVENTS) : next;
}

/** Parse defensivo do buffer salvo (forma errada → vazio). */
export function parseBuffer(raw: string | null): ClientEvent[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const types: readonly string[] = ['client_error', 'sync_failed', 'search_failed', 'join_failed'];
    return parsed
      .filter(
        (e): e is ClientEvent =>
          typeof e === 'object' &&
          e !== null &&
          types.includes((e as ClientEvent).type) &&
          typeof (e as ClientEvent).message === 'string' &&
          typeof (e as ClientEvent).at === 'number',
      )
      .slice(-MAX_BUFFER_EVENTS);
  } catch {
    return [];
  }
}
