import { describe, expect, it } from 'vitest';
import { Conflict, Unauthenticated, ExternalServiceUnavailable } from '../../../src/shared/errors.js';
import { SimulatedGateway } from '../../../src/infrastructure/adapters/simulated-gateway.js';
import { FakeClock } from '../../support/doubles/fake-clock.js';

function create() {
  const clock = new FakeClock('2026-03-01T10:00:00.000Z');
  const gateway = new SimulatedGateway({
    signatureSecret: 'secreto-de-firma-de-prueba-0123456789', urlBaseApi: 'http://localhost:3000', clock, // gitleaks:allow (valor ficticio)
  });
  return { reloj: clock, pasarela: gateway };
}

const session = { reference: 'ref-0001', amount: 150000, currency: 'DOP' as const, description: 'Reserva PP-ABC123' };

describe('pasarela simulada', () => {
  it('PR-14-006 · una notificación con firma válida se acepta; alterada, sin firma, de otro secreto o vencida → 401 [RS-20, S14]', async () => {
    const { pasarela: gateway, reloj: clock } = create();
    await gateway.createSession(session);
    const { cuerpo: body, firma: signature } = gateway.resolve('ref-0001', 'aprobado');
    expect(gateway.verifyNotification(body, signature)).toEqual({ reference: 'ref-0001', result: 'aprobado' });

    const expect401 = (c: string, f: string | undefined) => expect(() => gateway.verifyNotification(c, f)).toThrow(Unauthenticated);
    expect401(body.replace('aprobado', 'rechazado'), signature);
    expect401(body, undefined);
    expect401(body, 't=123,v1=abc');
    const other = new SimulatedGateway({ signatureSecret: 'otro-secreto-de-firma-0123456789abcd', urlBaseApi: 'x', clock }); // gitleaks:allow (valor ficticio)
    expect401(body, other.sign(body));
    // Una notificación capturada y reenviada 6 minutos después ya no vale (repetición).
    clock.advanceMinutes(6);
    expect401(body, signature);
  });

  it('PR-14-007 · crearSesion es idempotente por referencia; la consulta S2S refleja el resultado; sin_respuesta → 503 [RS-20, RN-09, S14]', async () => {
    const { pasarela: gateway } = create();
    const s1 = await gateway.createSession(session);
    const s2 = await gateway.createSession(session);
    expect(s2).toEqual(s1);
    expect(s1.pageUrl).toBe('http://localhost:3000/api/v1/pasarela-simulada/pagar/ref-0001');
    await expect(gateway.createSession({ ...session, amount: 1 })).rejects.toBeInstanceOf(Conflict);

    expect((await gateway.query('ref-0001')).result).toBe('pendiente');
    gateway.resolve('ref-0001', 'rechazado');
    // Un resultado ya fijado no cambia aunque se intente resolver de nuevo.
    gateway.resolve('ref-0001', 'aprobado');
    expect((await gateway.query('ref-0001')).result).toBe('rechazado');
    await expect(gateway.query('desconocida')).rejects.toBeInstanceOf(Conflict);

    gateway.setBehavior('sin_respuesta');
    await expect(gateway.query('ref-0001')).rejects.toBeInstanceOf(ExternalServiceUnavailable);
    await expect(gateway.createSession({ ...session, reference: 'ref-0002' })).rejects.toBeInstanceOf(ExternalServiceUnavailable);
  });

  it('PR-14-008 · los reembolsos son idempotentes por referencia y nunca superan lo cobrado [RN-17, S14]', async () => {
    const { pasarela: gateway } = create();
    await gateway.createSession(session);
    expect((await gateway.refund({ reference: 'ref-0001', refundReference: 'r1', amount: 100 })).result).toBe('rechazado');
    gateway.resolve('ref-0001', 'aprobado');
    expect((await gateway.refund({ reference: 'ref-0001', refundReference: 'r1', amount: 100000 })).result).toBe('aprobado');
    expect((await gateway.refund({ reference: 'ref-0001', refundReference: 'r1', amount: 100000 })).result).toBe('aprobado');
    expect((await gateway.refund({ reference: 'ref-0001', refundReference: 'r2', amount: 60000 })).result).toBe('rechazado');
    expect((await gateway.refund({ reference: 'ref-0001', refundReference: 'r3', amount: 50000 })).result).toBe('aprobado');
  });
});
