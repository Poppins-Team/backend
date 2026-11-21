import { describe, expect, it } from 'vitest';
import { crearLoggerPino } from '../../../src/infraestructura/adaptadores/logger-pino.js';
import { CorreoRegistro, MapasFalso, PushRegistro } from '../../../src/infraestructura/adaptadores/registro-y-falsos.js';
import { contratoAdministradorAuth } from '../../apoyo/contratos/contrato-administrador-auth.js';
import { contratoAlmacen } from '../../apoyo/contratos/contrato-almacen.js';
import { AdministradorAuthMemoria } from '../../apoyo/dobles/administrador-auth-memoria.js';
import { AlmacenMemoria, PublicadorMemoria } from '../../apoyo/dobles/otros-dobles.js';
import { RelojFalso } from '../../apoyo/dobles/reloj-falso.js';

describe('adaptadores de registro y falsos', () => {
  it('PR-14-009 · push y correo de registro devuelven sin_canal y registran sin el cuerpo ni el correo completo [D-14, RS-17]', async () => {
    const lineas: string[] = [];
    const logger = crearLoggerPino({ nivel: 'info', destino: { write: (s: string) => { lineas.push(s); } } });
    const push = await new PushRegistro(logger).enviar({
      destinatario: { tipo: 'usuario', id: 'u-1' }, titulo: 'Reserva confirmada', cuerpo: 'CANARIO-cuerpo',
    });
    const correo = await new CorreoRegistro(logger).enviar({ para: 'CANARIO-persona@ejemplo.do', asunto: 'Hola', texto: 'CANARIO-texto' });
    expect(push).toBe('sin_canal');
    expect(correo).toBe('sin_canal');
    const log = lineas.join('');
    expect(log).toContain('Reserva confirmada');
    expect(log).toContain('ejemplo.do');
    expect(log).not.toContain('CANARIO');
  });

  it('PR-14-010 · mapas falso estima minutos por distancia en línea recta, con un mínimo de 1 [D-15]', async () => {
    const mapas = new MapasFalso();
    // Santo Domingo: Zona Colonial → Piantini (~6 km) ≈ 15 min a 25 km/h.
    const min = await mapas.estimarMinutos({ lat: 18.4733, lng: -69.8855 }, { lat: 18.4719, lng: -69.9370 });
    expect(min).toBeGreaterThanOrEqual(12);
    expect(min).toBeLessThanOrEqual(16);
    expect(await mapas.estimarMinutos({ lat: 18.47, lng: -69.9 }, { lat: 18.47, lng: -69.9 })).toBe(1);
  });

  it('PR-14-011 · el reloj falso y el publicador en memoria permiten controlar tiempo y fallas [§5.4]', async () => {
    const reloj = new RelojFalso('2026-01-01T00:00:00.000Z');
    reloj.avanzarMinutos(25);
    expect(reloj.ahora().toISOString()).toBe('2026-01-01T00:25:00.000Z');
    const pub = new PublicadorMemoria();
    await pub.publicar('r-1', { evento: 'estado', carga: { estado_reserva: 'confirmada' } });
    expect(pub.publicados).toHaveLength(1);
    pub.fallar = true;
    await expect(pub.publicar('r-1', { evento: 'cierre', carga: {} })).rejects.toThrow();
  });
});

describe('contrato de AdministradorAuth (doble en memoria)', () => {
  const doble = new AdministradorAuthMemoria();
  contratoAdministradorAuth(
    () => ({ auth: doble, iniciarSesion: (c, p) => doble.iniciarSesion(c, p), anotar: () => undefined }),
    { crearYObtener: 'PR-14-012', duplicado: 'PR-14-013', cambiosYSuspension: 'PR-14-014', sesiones: 'PR-14-015', eliminar: 'PR-14-016' },
  );
});

describe('contrato de AlmacenArchivos (doble en memoria)', () => {
  const doble = new AlmacenMemoria();
  contratoAlmacen(() => ({ almacen: doble, leerUrl: async (u) => doble.leer(u), anotar: () => undefined }), 'PR-14-017');
});
