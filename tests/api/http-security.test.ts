import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp, ALLOWED_ORIGIN } from '../support/http/test-app.js';

/** Comprueba la forma uniforme `{ error: { codigo, mensaje, referencia } }` y que la referencia es el correlationId. */
function expectUniformError(res: request.Response, status: number, code: string): void {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/application\/json/);
  expect(res.body).toHaveProperty('error');
  expect(res.body.error.codigo).toBe(code);
  expect(typeof res.body.error.mensaje).toBe('string');
  expect(res.body.error.referencia).toBe(res.headers['x-correlation-id']);
}

describe('http seguro', () => {
  it('PR-12-001 · las cabeceras de seguridad están presentes y no hay X-Powered-By [S7, RS-11]', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/api/v1/salud');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toMatch(/max-age=31536000; includeSubDomains/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('PR-12-002 · un origen permitido recibe la cabecera CORS y su preflight responde 204 [S7, RS-11]', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/api/v1/salud').set('Origin', ALLOWED_ORIGIN);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);

    const pre = await request(app)
      .options('/api/v1/salud')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,idempotency-key');
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-headers']).toMatch(/Idempotency-Key/);
  });

  it('PR-12-003 · un origen no permitido es rechazado con 403 y sin cabecera CORS [S7, RS-11]', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/api/v1/salud').set('Origin', 'https://atacante.example');
    expectUniformError(res, 403, 'origin_not_allowed');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('PR-12-004 · un cuerpo mayor a 100 KB responde 413 con el formato uniforme [S7, Q6, RS-11]', async () => {
    const { app } = createTestApp();
    const large = JSON.stringify({ relleno: 'x'.repeat(101 * 1024) });
    const res = await request(app).post('/api/v1/salud').set('Content-Type', 'application/json').send(large);
    expectUniformError(res, 413, 'payload_too_large');
  });

  it('PR-12-005 · un JSON malformado responde 400 json_invalido [Q6, RS-08]', async () => {
    const { app } = createTestApp();
    const res = await request(app).post('/api/v1/salud').set('Content-Type', 'application/json').send('{"a":');
    expectUniformError(res, 400, 'invalid_json');
  });

  it('PR-12-006 · una ruta inexistente responde 404 con referencia igual al X-Correlation-Id [Q6]', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/api/v1/no-existe');
    expectUniformError(res, 404, 'route_not_found');
    expect(res.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('PR-12-007 · un X-Correlation-Id válido se respeta y uno inválido se reemplaza [Q6, RS-22]', async () => {
    const { app } = createTestApp();
    const own = await request(app).get('/api/v1/salud').set('X-Correlation-Id', 'cliente-abc-12345');
    expect(own.headers['x-correlation-id']).toBe('cliente-abc-12345');

    for (const invalid of ['corto', '<script>alert(1)</script>', 'a'.repeat(65), 'id con espacios "x":1']) {
      const res = await request(app).get('/api/v1/salud').set('X-Correlation-Id', invalid);
      expect(res.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it('PR-12-008 · un error no controlado responde 500 genérico sin traza; la traza queda en el log con la misma referencia [S16, RS-22, Q6]', async () => {
    const { app, logLines } = createTestApp({
      http: {},
      casos: {
        query: async () => {
          throw new Error('fallo interno: SELECT * FROM usuario WHERE CANARIO-sql');
        },
      },
    });
    const res = await request(app).get('/api/v1/salud');
    expectUniformError(res, 500, 'internal_error');
    expect(res.body.error.mensaje).toBe('Ocurrió un error interno');
    expect(JSON.stringify(res.body)).not.toMatch(/CANARIO|SELECT|stack|at .*\.ts/);
    expect(Object.keys(res.body.error).sort()).toEqual(['codigo', 'mensaje', 'referencia']);

    const line = logLines().find((l) => l.msg === 'unhandled error');
    expect(line?.correlationId).toBe(res.body.error.referencia);
    expect(JSON.stringify(line?.err)).toContain('stack');
  });

  it('PR-12-009 · al superar el límite global por IP responde 429 con cabeceras RateLimit y lo registra como auditoría [RS-12, Q6]', async () => {
    const { app, logLines } = createTestApp({ http: { globalRateLimitPerMinute: 3 } });
    for (let i = 0; i < 3; i++) {
      expect((await request(app).get('/api/v1/salud')).status).toBe(200);
    }
    const res = await request(app).get('/api/v1/salud');
    expectUniformError(res, 429, 'rate_limit_exceeded');
    expect(res.headers['ratelimit-policy']).toBeDefined();
    expect(logLines().some((l) => l.type === 'audit' && l.status === 429)).toBe(true);
  });

  it('PR-12-010 · un canario de token, contraseña, documento o tarjeta no aparece en los logs [S16, RS-22]', async () => {
    const { app, logger, logText } = createTestApp();
    await request(app)
      .post('/api/v1/no-existe?token=CANARIO-token-query')
      .set('Authorization', 'Bearer CANARIO-token-cabecera')
      .send({ password: 'CANARIO-contrasena', documento_identidad: 'CANARIO-documento', tarjeta: '4111111111111111' });

    logger.info({
      password: 'CANARIO-p1',
      usuario: { contrasena: 'CANARIO-p2', documento_identidad: 'CANARIO-d1' },
      pago: { token_pasarela: 'CANARIO-t1', detalle: { cvv: 'CANARIO-c1', numero_cuenta: 'CANARIO-n1' } },
      authorization: 'Bearer CANARIO-a1',
    }, 'prueba de redacción');

    const log = logText();
    expect(log).toContain('[redactado]');
    expect(log).not.toMatch(/CANARIO|4111111111111111/);
  });
});
