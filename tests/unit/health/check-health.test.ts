import { describe, expect, it } from 'vitest';
import { combineStatuses } from '../../../src/domain/health/health-status.js';
import type { Clock } from '../../../src/shared/clock.js';
import type { ComponentProbe } from '../../../src/domain/health/ports.js';
import { createHealthQuery } from '../../../src/application/health/check-health.js';

const fakeClock: Clock = {
  now: () => new Date('2026-01-01T00:00:00.000Z'),
};

class OkProbe implements ComponentProbe {
  readonly name = 'ok-sonda';
  async check(): Promise<boolean> { return true; }
}

class FailingProbe implements ComponentProbe {
  readonly name = 'falla-sonda';
  async check(): Promise<boolean> { return false; }
}

class ThrowingProbe implements ComponentProbe {
  readonly name = 'lanza-sonda';
  async check(): Promise<boolean> { throw new Error('Falla intencionada'); }
}

describe('salud-unitarias', () => {
  it('PR-11-013 · con todas las sondas ok el estado es ok y la fecha sale del reloj [A1]', async () => {
    const query = createHealthQuery({
      probes: [new OkProbe(), new OkProbe()],
      clock: fakeClock,
    });
    const health = await query();

    expect(health.estado).toBe('ok');
    expect(health.fecha).toBe('2026-01-01T00:00:00.000Z');
    expect(health.componentes['ok-sonda']).toBe('ok');
  });

  it('PR-11-014 · una sonda que falla o lanza deja el estado degradado sin lanzar [A1]', async () => {
    const failingQuery = createHealthQuery({
      probes: [new OkProbe(), new FailingProbe()],
      clock: fakeClock,
    });
    const failingHealth = await failingQuery();
    expect(failingHealth.estado).toBe('degradado');
    expect(failingHealth.componentes['falla-sonda']).toBe('falla');

    const throwingQuery = createHealthQuery({
      probes: [new OkProbe(), new ThrowingProbe()],
      clock: fakeClock,
    });
    const throwingHealth = await throwingQuery();
    expect(throwingHealth.estado).toBe('degradado');
    expect(throwingHealth.componentes['lanza-sonda']).toBe('falla');
  });

  it('PR-12-017 · una sonda que no responde dentro del límite cuenta como falla y la consulta no espera de más [RS-22]', async () => {
    const hanging: ComponentProbe = { name: 'colgada', check: () => new Promise<boolean>(() => undefined) };
    const query = createHealthQuery({ probes: [new OkProbe(), hanging], clock: fakeClock, timeoutMs: 50 });
    const start = Date.now();
    const health = await query();
    expect(Date.now() - start).toBeLessThan(1000);
    expect(health.estado).toBe('degradado');
    expect(health.componentes).toEqual({ 'ok-sonda': 'ok', colgada: 'falla' });
  });

  it('PR-11-015 · combinarEstados sin componentes es ok [A1]', () => {
    expect(combineStatuses({})).toBe('ok');
    expect(combineStatuses({ a: 'ok', b: 'ok' })).toBe('ok');
    expect(combineStatuses({ a: 'ok', b: 'falla' })).toBe('degradado');
    expect(combineStatuses({ a: 'falla', b: 'falla' })).toBe('degradado');
  });
});
