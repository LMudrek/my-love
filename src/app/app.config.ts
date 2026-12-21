import { registerLocaleData } from '@angular/common';
import { HttpClient, provideHttpClient, withFetch } from '@angular/common/http';
import localePt from '@angular/common/locales/pt';
import {
  ApplicationConfig,
  ErrorHandler,
  inject,
  LOCALE_ID,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideZoneChangeDetection,
} from '@angular/core';
import { environment } from '../environments/environment';
import { WorkerCoupleAdapter } from './infrastructure/http/worker-couple.adapter';
import { WorkerHttpClient } from './infrastructure/http/worker-http-client';
import { WorkerSyncAdapter } from './infrastructure/http/worker-sync.adapter';
import {
  GlobalErrorHandler,
  TelemetryService,
} from './infrastructure/observability/telemetry.service';
import { FallbackSearchAdapter } from './infrastructure/search/fallback-search.adapter';
import { TvMazeSearchAdapter } from './infrastructure/search/tvmaze-search.adapter';
import { LocalStorageSessionStore } from './infrastructure/storage/local-storage-session.store';
import { LocalStorageTitleRepository } from './infrastructure/storage/local-storage-title.repository';
import { CryptoIdGenerator } from './infrastructure/system/crypto-id.generator';
import { SystemClock } from './infrastructure/system/system-clock';
import {
  CLOCK,
  COUPLE_PORT,
  ID_GENERATOR,
  SESSION_STORE,
  SYNC_PORT,
  TELEMETRY,
  TITLE_REPOSITORY,
  TITLE_SEARCH_PORT,
} from './presentation/state/ports.tokens';
import { SyncService } from './presentation/state/sync.service';

// pt-BR: o CurrencyPipe formata BRL como "R$ 120,00" (REQ-06); sem isso,
// o padrão en-US renderiza "R$120.00" num app todo em português.
registerLocaleData(localePt);

/**
 * Composition root (T21): o único lugar que conhece os adaptadores.
 * A apresentação injeta as portas por token; aqui cada porta ganha a
 * implementação atual (localStorage, Worker HTTP, TVMaze, telemetria).
 */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideHttpClient(withFetch()),
    { provide: LOCALE_ID, useValue: 'pt-BR' },
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    // Liga o sync na abertura (T20) — sem depender de um inject()
    // "só para instanciar" no componente raiz.
    provideAppInitializer(() => {
      inject(SyncService);
    }),
    { provide: TITLE_REPOSITORY, useFactory: () => new LocalStorageTitleRepository() },
    { provide: CLOCK, useFactory: () => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: () => new CryptoIdGenerator() },
    { provide: SESSION_STORE, useFactory: () => new LocalStorageSessionStore() },
    { provide: TELEMETRY, useExisting: TelemetryService },
    {
      provide: WorkerHttpClient,
      useFactory: () => {
        const sessionStore = inject(SESSION_STORE);
        const telemetry = inject(TELEMETRY);
        return new WorkerHttpClient({
          baseUrl: environment.workerUrl,
          // O token vem da sessão persistida (mesma fonte do sinal do
          // SyncService, que salva/limpa o storage a cada mudança).
          getToken: () => sessionStore.load()?.memberToken ?? null,
          onFailure: (method, path, detail, correlationId) =>
            telemetry.record('sync_failed', `${method} ${path} ${detail}`, correlationId),
          onSuccess: (token) => void telemetry.flush(token),
        });
      },
    },
    {
      provide: SYNC_PORT,
      useFactory: () => new WorkerSyncAdapter(inject(WorkerHttpClient)),
    },
    {
      provide: COUPLE_PORT,
      useFactory: () => new WorkerCoupleAdapter(inject(WorkerHttpClient)),
    },
    {
      provide: TITLE_SEARCH_PORT,
      // Ordem atual: TVMaze (sem chave) — o TMDB entra na lista quando
      // houver chave (T25), antes do TVMaze.
      useFactory: () => new FallbackSearchAdapter([new TvMazeSearchAdapter(inject(HttpClient))]),
    },
  ],
};
