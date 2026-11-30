import { describe, expect, it } from 'vitest';
import { loadConfig, ConfigError } from '../../../src/config/config.js';
import { fakeEnvironment } from '../../support/http/test-app.js';

function errorOf(env: Record<string, string | undefined>): ConfigError {
  try {
    loadConfig(env);
  } catch (e) {
    if (e instanceof ConfigError) return e;
    throw e;
  }
  throw new Error('se esperaba ErrorConfiguracion');
}

describe('configuración', () => {
  it('PR-12-012 · un entorno completo produce la configuración tipada con sus valores por defecto [RS-23]', () => {
    const c = loadConfig(fakeEnvironment());
    expect(c.environment).toBe('test');
    expect(c.port).toBe(0);
    expect(c.encryptionKey).toHaveLength(32);
    expect(c.http.corsOrigins).toEqual(['https://app.poppins.test']);
    expect(c.http.globalRateLimitPerMinute).toBe(300);
    expect(c.business).toEqual({
      defaultCommission: 15, itbisRate: 18, confirmedCancellationPenalty: 15, enRouteCancellationPenalty: 30, punctualityToleranceMinutes: 15,
    });
    expect(c.slaHours).toEqual({});
    expect(c.auth.confirmEmailOnCreate).toBe(false);
    expect(c.jwt.secret).toBeUndefined();
  });

  it('PR-12-013 · una variable que falta o es inválida detiene el arranque nombrando la variable sin mostrar valores [RS-23, S16]', () => {
    const e = errorOf(fakeEnvironment({ SUPABASE_URL: '', DATABASE_URL: 'mysql://CANARIO-x', PORT: 'CANARIO-puerto' }));
    const variables = e.problems.map((p) => p.variable).sort();
    expect(variables).toEqual(['DATABASE_URL', 'PORT', 'SUPABASE_URL']);
    expect(e.problems.find((p) => p.variable === 'SUPABASE_URL')?.problem).toBe('falta');
    expect(e.message).toContain('SUPABASE_URL');
    expect(e.message).not.toContain('CANARIO');
    // Los secretos válidos del entorno tampoco aparecen.
    expect(e.message).not.toMatch(/service-role|clave-bd|secreto-firma/);
  });

  it('PR-12-014 · una ENCRYPTION_KEY que no mide 32 bytes en base64 es rechazada [RS-15]', () => {
    const short = errorOf(fakeEnvironment({ ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }));
    expect(short.problems).toEqual([{ variable: 'ENCRYPTION_KEY', problem: 'debe ser base64 de exactamente 32 bytes' }]);
    const noBase64 = errorOf(fakeEnvironment({ ENCRYPTION_KEY: 'no es base64!!' }));
    expect(noBase64.problems[0]?.variable).toBe('ENCRYPTION_KEY');
  });

  it('PR-12-015 · en producción se exige lista de orígenes CORS y JWKS o secreto JWT [RS-11, RS-01]', () => {
    const e = errorOf(fakeEnvironment({ NODE_ENV: 'production', CORS_ORIGINS: '', JWT_JWKS_URL: '' }));
    expect(e.problems.map((p) => p.variable).sort()).toEqual(['CORS_ORIGINS', 'JWT_JWKS_URL']);
    const withPath = errorOf(fakeEnvironment({ CORS_ORIGINS: 'https://app.poppins.test/ruta' }));
    expect(withPath.problems[0]?.variable).toBe('CORS_ORIGINS');
  });
});
