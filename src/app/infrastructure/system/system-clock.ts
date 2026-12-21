import { Clock } from '../../domain/ports/clock.port';

/** Relógio do sistema (T11). */
export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
}
