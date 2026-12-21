import { ErrorHandler, inject, Injectable, Injector } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ClientEventType, TelemetryPort } from '../../domain/ports/telemetry.port';
import {
  appendToBuffer,
  ClientEvent,
  makeClientEvent,
  MAX_BATCH_EVENTS,
  parseBuffer,
} from './telemetry-logic';

const BUFFER_KEY = 'central-do-casal-telemetry-v1';

/**
 * Telemetria enxuta do front (REQ-OBS-05): buffer local limitado
 * (50 eventos) + envio em lote ao Worker só quando há sessão da central
 * (endpoint autenticado, com rate limit). Sem sessão, fica só local —
 * nada é enviado anonimamente. Falha de envio mantém o buffer para a
 * próxima tentativa; telemetria nunca quebra o app.
 */
@Injectable({ providedIn: 'root' })
export class TelemetryService implements TelemetryPort {
  private buffer: ClientEvent[] = this.load();
  private flushing = false;

  record(type: ClientEventType, message: string, correlationId?: string): void {
    this.buffer = appendToBuffer(
      this.buffer,
      makeClientEvent(type, message, Date.now(), correlationId),
    );
    this.save();
  }

  /** Envia até MAX_BATCH_EVENTS eventos; devolve quantos foram aceitos. */
  async flush(memberToken: string | null): Promise<number> {
    if (!memberToken || this.flushing || this.buffer.length === 0) return 0;
    if (!environment.workerUrl.trim()) return 0;
    this.flushing = true;
    const batch = this.buffer.slice(0, MAX_BATCH_EVENTS);
    try {
      const res = await fetch(`${environment.workerUrl.replace(/\/$/, '')}/api/telemetry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ events: batch }),
      });
      if (!res.ok) return 0;
      this.buffer = this.buffer.slice(batch.length);
      this.save();
      return batch.length;
    } catch {
      return 0;
    } finally {
      this.flushing = false;
    }
  }

  private load(): ClientEvent[] {
    try {
      return parseBuffer(localStorage.getItem(BUFFER_KEY));
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      localStorage.setItem(BUFFER_KEY, JSON.stringify(this.buffer));
    } catch {
      // Sem storage, o buffer vive só em memória nesta aba.
    }
  }
}

/**
 * ErrorHandler global: registra o erro na telemetria (mensagem
 * sanitizada, sem dado do usuário) e mantém o console.error original.
 */
@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private readonly injector = inject(Injector);

  handleError(error: unknown): void {
    try {
      const message = error instanceof Error ? error.message : String(error);
      this.injector.get(TelemetryService).record('client_error', message);
    } catch {
      // Telemetria nunca pode quebrar o tratamento de erro.
    }
    console.error(error);
  }
}
