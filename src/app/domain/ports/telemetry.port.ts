/** Tipos de evento de telemetria do front (observability, PR #7). */
export type ClientEventType = 'client_error' | 'sync_failed' | 'search_failed' | 'join_failed';

/**
 * Porta de telemetria (T21): quem registra/envia é o adaptador em
 * infrastructure/observability; apresentação e sync só conhecem isto.
 * Telemetria nunca quebra o app e só envia com sessão da central.
 */
export interface TelemetryPort {
  record(type: ClientEventType, message: string, correlationId?: string): void;
  /** Envia o lote pendente; devolve quantos eventos foram aceitos. */
  flush(memberToken: string | null): Promise<number>;
}
