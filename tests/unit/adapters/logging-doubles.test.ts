import { describe, expect, it } from 'vitest';
import { createPinoLogger } from '../../../src/infrastructure/adapters/pino-logger.js';
import { LoggingEmail, FakeMaps, LoggingPush } from '../../../src/infrastructure/adapters/logging-and-fakes.js';
import { authAdminContract } from '../../support/contracts/auth-admin-contract.js';
import { storageContract } from '../../support/contracts/storage-contract.js';
import { InMemoryAuthAdmin } from '../../support/doubles/in-memory-auth-admin.js';
import { InMemoryStorage, InMemoryPublisher } from '../../support/doubles/other-doubles.js';
import { FakeClock } from '../../support/doubles/fake-clock.js';

describe('adaptadores de registro y falsos', () => {
  it('PR-14-009 · push y correo de registro devuelven sin_canal y registran sin el cuerpo ni el correo completo [D-14, RS-17]', async () => {
    const lines: string[] = [];
    const logger = createPinoLogger({ level: 'info', destination: { write: (s: string) => { lines.push(s); } } });
    const push = await new LoggingPush(logger).send({
      recipient: { type: 'usuario', id: 'u-1' }, title: 'Reserva confirmada', body: 'CANARIO-cuerpo',
    });
    const email = await new LoggingEmail(logger).send({ for: 'CANARIO-persona@ejemplo.do', subject: 'Hola', text: 'CANARIO-texto' });
    expect(push).toBe('sin_canal');
    expect(email).toBe('sin_canal');
    const log = lines.join('');
    expect(log).toContain('Reserva confirmada');
    expect(log).toContain('ejemplo.do');
    expect(log).not.toContain('CANARIO');
  });

  it('PR-14-010 · mapas falso estima minutos por distancia en línea recta, con un mínimo de 1 [D-15]', async () => {
    const maps = new FakeMaps();
    // Santo Domingo: Zona Colonial → Piantini (~6 km) ≈ 15 min a 25 km/h.
    const min = await maps.estimateMinutes({ lat: 18.4733, lng: -69.8855 }, { lat: 18.4719, lng: -69.9370 });
    expect(min).toBeGreaterThanOrEqual(12);
    expect(min).toBeLessThanOrEqual(16);
    expect(await maps.estimateMinutes({ lat: 18.47, lng: -69.9 }, { lat: 18.47, lng: -69.9 })).toBe(1);
  });

  it('PR-14-011 · el reloj falso y el publicador en memoria permiten controlar tiempo y fallas [§5.4]', async () => {
    const clock = new FakeClock('2026-01-01T00:00:00.000Z');
    clock.advanceMinutes(25);
    expect(clock.now().toISOString()).toBe('2026-01-01T00:25:00.000Z');
    const pub = new InMemoryPublisher();
    await pub.publish('r-1', { event: 'estado', payload: { estado_reserva: 'confirmada' } });
    expect(pub.published).toHaveLength(1);
    pub.fail = true;
    await expect(pub.publish('r-1', { event: 'cierre', payload: {} })).rejects.toThrow();
  });
});

describe('contrato de AdministradorAuth (doble en memoria)', () => {
  const double = new InMemoryAuthAdmin();
  authAdminContract(
    () => ({ auth: double, startSession: (c, p) => double.startSession(c, p), note: () => undefined }),
    { createAndGet: 'PR-14-012', duplicate: 'PR-14-013', changesAndSuspension: 'PR-14-014', sessions: 'PR-14-015', delete: 'PR-14-016' },
  );
});

describe('contrato de AlmacenArchivos (doble en memoria)', () => {
  const double = new InMemoryStorage();
  storageContract(() => ({ storage: double, readUrl: async (u) => double.read(u), note: () => undefined }), 'PR-14-017');
});
