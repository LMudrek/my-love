import { InjectionToken } from '@angular/core';
import { Clock } from '@domain/ports/clock.port';
import { CouplePort } from '@domain/ports/couple.port';
import { IdGenerator } from '@domain/ports/id-generator.port';
import { SessionStore } from '@domain/ports/session-store.port';
import { SyncPort } from '@domain/ports/sync.port';
import { TelemetryPort } from '@domain/ports/telemetry.port';
import { TitleRepository } from '@domain/ports/title-repository.port';
import { TitleSearchPort } from '@domain/ports/title-search.port';

/**
 * Tokens de DI das portas (T21): a apresentação injeta a porta, o
 * composition root (app.config.ts) escolhe o adaptador. É o que permite
 * o core/ morrer sem a apresentação importar infrastructure/ (lint).
 */
export const TITLE_REPOSITORY = new InjectionToken<TitleRepository>('TitleRepository');
export const CLOCK = new InjectionToken<Clock>('Clock');
export const ID_GENERATOR = new InjectionToken<IdGenerator>('IdGenerator');
export const SESSION_STORE = new InjectionToken<SessionStore>('SessionStore');
export const SYNC_PORT = new InjectionToken<SyncPort>('SyncPort');
export const COUPLE_PORT = new InjectionToken<CouplePort>('CouplePort');
export const TITLE_SEARCH_PORT = new InjectionToken<TitleSearchPort>('TitleSearchPort');
export const TELEMETRY = new InjectionToken<TelemetryPort>('TelemetryPort');
