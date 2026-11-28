import type { Clock } from '../../../src/shared/clock.js';

/** Reloj controlable: permite probar la ventana de 25 minutos sin esperar (§5.4). */
export class FakeClock implements Clock {
  private current: number;

  constructor(start: Date | string = '2026-01-01T12:00:00.000Z') {
    this.current = new Date(start).getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current += ms;
  }

  advanceMinutes(minutes: number): void {
    this.advance(minutes * 60_000);
  }

  set(date: Date | string): void {
    this.current = new Date(date).getTime();
  }
}
