import { describe, expect, it } from 'vitest';
import { cargarConfiguracion, ErrorConfiguracion } from '../../../src/config/config.js';
import { entornoFalso } from '../../support/http/test-app.js';

function errorDe(env: Record<string, string | undefined>): ErrorConfiguracion {
  try {
    cargarConfiguracion(env);
  } catch (e) {
    if (e instanceof ErrorConfiguracion) return e;
    throw e;
  }
  throw new Error('se esperaba ErrorConfiguracion');
}

describe('configuración', () => {
  it('PR-12-012 · un entorno completo produce la configuración tipada con sus valores por defecto [RS-23]', () => {
    const c = cargarConfiguracion(entornoFalso());
    expect(c.entorno).toBe('test');
    expect(c.puerto).toBe(0);
    expect(c.cifradoLlave).toHaveLength(32);
    expect(c.http.corsOrigenes).toEqual(['https://app.poppins.test']);
    expect(c.http.limiteGlobalPorMinuto).toBe(300);
    expect(c.negocio).toEqual({
      comisionPorDefecto: 15, itbisTasa: 0, penalidadCancelacionConfirmada: 15, penalidadCancelacionEnCamino: 30, punctualityToleranceMinutes: 15,
    });
    expect(c.slaHoras).toEqual({});
    expect(c.auth.correoConfirmadoAlCrear).toBe(false);
    expect(c.jwt.secreto).toBeUndefined();
  });

  it('PR-12-013 · una variable que falta o es inválida detiene el arranque nombrando la variable sin mostrar valores [RS-23, S16]', () => {
    const e = errorDe(entornoFalso({ SUPABASE_URL: '', DATABASE_URL: 'mysql://CANARIO-x', PUERTO: 'CANARIO-puerto' }));
    const variables = e.problemas.map((p) => p.variable).sort();
    expect(variables).toEqual(['DATABASE_URL', 'PUERTO', 'SUPABASE_URL']);
    expect(e.problemas.find((p) => p.variable === 'SUPABASE_URL')?.problema).toBe('falta');
    expect(e.message).toContain('SUPABASE_URL');
    expect(e.message).not.toContain('CANARIO');
    // Los secretos válidos del entorno tampoco aparecen.
    expect(e.message).not.toMatch(/service-role|clave-bd|secreto-firma/);
  });

  it('PR-12-014 · una CIFRADO_LLAVE que no mide 32 bytes en base64 es rechazada [RS-15]', () => {
    const corta = errorDe(entornoFalso({ CIFRADO_LLAVE: Buffer.alloc(16).toString('base64') }));
    expect(corta.problemas).toEqual([{ variable: 'CIFRADO_LLAVE', problema: 'debe ser base64 de exactamente 32 bytes' }]);
    const noBase64 = errorDe(entornoFalso({ CIFRADO_LLAVE: 'no es base64!!' }));
    expect(noBase64.problemas[0]?.variable).toBe('CIFRADO_LLAVE');
  });

  it('PR-12-015 · en producción se exige lista de orígenes CORS y JWKS o secreto JWT [RS-11, RS-01]', () => {
    const e = errorDe(entornoFalso({ NODE_ENV: 'production', CORS_ORIGENES: '', JWT_JWKS_URL: '' }));
    expect(e.problemas.map((p) => p.variable).sort()).toEqual(['CORS_ORIGENES', 'JWT_JWKS_URL']);
    const conRuta = errorDe(entornoFalso({ CORS_ORIGENES: 'https://app.poppins.test/ruta' }));
    expect(conRuta.problemas[0]?.variable).toBe('CORS_ORIGENES');
  });
});
