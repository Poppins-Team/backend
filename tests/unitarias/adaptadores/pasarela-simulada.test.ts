import { describe, expect, it } from 'vitest';
import { Conflicto, NoAutenticado, ServicioExternoNoDisponible } from '../../../src/compartido/errores.js';
import { PasarelaSimulada } from '../../../src/infraestructura/adaptadores/pasarela-simulada.js';
import { RelojFalso } from '../../apoyo/dobles/reloj-falso.js';

function crear() {
  const reloj = new RelojFalso('2026-03-01T10:00:00.000Z');
  const pasarela = new PasarelaSimulada({
    secretoFirma: 'secreto-de-firma-de-prueba-0123456789', urlBaseApi: 'http://localhost:3000', reloj, // gitleaks:allow (valor ficticio)
  });
  return { reloj, pasarela };
}

const sesion = { referencia: 'ref-0001', monto: 150000, moneda: 'DOP' as const, descripcion: 'Reserva PP-ABC123' };

describe('pasarela simulada', () => {
  it('PR-14-006 · una notificación con firma válida se acepta; alterada, sin firma, de otro secreto o vencida → 401 [RS-20, S14]', async () => {
    const { pasarela, reloj } = crear();
    await pasarela.crearSesion(sesion);
    const { cuerpo, firma } = pasarela.resolver('ref-0001', 'aprobado');
    expect(pasarela.verificarNotificacion(cuerpo, firma)).toEqual({ referencia: 'ref-0001', resultado: 'aprobado' });

    const esperar401 = (c: string, f: string | undefined) => expect(() => pasarela.verificarNotificacion(c, f)).toThrow(NoAutenticado);
    esperar401(cuerpo.replace('aprobado', 'rechazado'), firma);
    esperar401(cuerpo, undefined);
    esperar401(cuerpo, 't=123,v1=abc');
    const otra = new PasarelaSimulada({ secretoFirma: 'otro-secreto-de-firma-0123456789abcd', urlBaseApi: 'x', reloj }); // gitleaks:allow (valor ficticio)
    esperar401(cuerpo, otra.firmar(cuerpo));
    // Una notificación capturada y reenviada 6 minutos después ya no vale (repetición).
    reloj.avanzarMinutos(6);
    esperar401(cuerpo, firma);
  });

  it('PR-14-007 · crearSesion es idempotente por referencia; la consulta S2S refleja el resultado; sin_respuesta → 503 [RS-20, RN-09, S14]', async () => {
    const { pasarela } = crear();
    const s1 = await pasarela.crearSesion(sesion);
    const s2 = await pasarela.crearSesion(sesion);
    expect(s2).toEqual(s1);
    expect(s1.urlPagina).toBe('http://localhost:3000/api/v1/pasarela-simulada/pagar/ref-0001');
    await expect(pasarela.crearSesion({ ...sesion, monto: 1 })).rejects.toBeInstanceOf(Conflicto);

    expect((await pasarela.consultar('ref-0001')).resultado).toBe('pendiente');
    pasarela.resolver('ref-0001', 'rechazado');
    // Un resultado ya fijado no cambia aunque se intente resolver de nuevo.
    pasarela.resolver('ref-0001', 'aprobado');
    expect((await pasarela.consultar('ref-0001')).resultado).toBe('rechazado');
    await expect(pasarela.consultar('desconocida')).rejects.toBeInstanceOf(Conflicto);

    pasarela.fijarComportamiento('sin_respuesta');
    await expect(pasarela.consultar('ref-0001')).rejects.toBeInstanceOf(ServicioExternoNoDisponible);
    await expect(pasarela.crearSesion({ ...sesion, referencia: 'ref-0002' })).rejects.toBeInstanceOf(ServicioExternoNoDisponible);
  });

  it('PR-14-008 · los reembolsos son idempotentes por referencia y nunca superan lo cobrado [RN-17, S14]', async () => {
    const { pasarela } = crear();
    await pasarela.crearSesion(sesion);
    expect((await pasarela.reembolsar({ referencia: 'ref-0001', referenciaReembolso: 'r1', monto: 100 })).resultado).toBe('rechazado');
    pasarela.resolver('ref-0001', 'aprobado');
    expect((await pasarela.reembolsar({ referencia: 'ref-0001', referenciaReembolso: 'r1', monto: 100000 })).resultado).toBe('aprobado');
    expect((await pasarela.reembolsar({ referencia: 'ref-0001', referenciaReembolso: 'r1', monto: 100000 })).resultado).toBe('aprobado');
    expect((await pasarela.reembolsar({ referencia: 'ref-0001', referenciaReembolso: 'r2', monto: 60000 })).resultado).toBe('rechazado');
    expect((await pasarela.reembolsar({ referencia: 'ref-0001', referenciaReembolso: 'r3', monto: 50000 })).resultado).toBe('aprobado');
  });
});
