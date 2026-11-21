import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { crearAppPrueba, ORIGEN_PERMITIDO } from '../apoyo/http/app-prueba.js';

/** Comprueba la forma uniforme `{ error: { codigo, mensaje, referencia } }` y que la referencia es el correlationId. */
function esperarErrorUniforme(res: request.Response, estado: number, codigo: string): void {
  expect(res.status).toBe(estado);
  expect(res.headers['content-type']).toMatch(/application\/json/);
  expect(res.body).toHaveProperty('error');
  expect(res.body.error.codigo).toBe(codigo);
  expect(typeof res.body.error.mensaje).toBe('string');
  expect(res.body.error.referencia).toBe(res.headers['x-correlation-id']);
}

describe('http seguro', () => {
  it('PR-12-001 · las cabeceras de seguridad están presentes y no hay X-Powered-By [S7, RS-11]', async () => {
    const { app } = crearAppPrueba();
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
    const { app } = crearAppPrueba();
    const res = await request(app).get('/api/v1/salud').set('Origin', ORIGEN_PERMITIDO);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGEN_PERMITIDO);

    const pre = await request(app)
      .options('/api/v1/salud')
      .set('Origin', ORIGEN_PERMITIDO)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,idempotency-key');
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-headers']).toMatch(/Idempotency-Key/);
  });

  it('PR-12-003 · un origen no permitido es rechazado con 403 y sin cabecera CORS [S7, RS-11]', async () => {
    const { app } = crearAppPrueba();
    const res = await request(app).get('/api/v1/salud').set('Origin', 'https://atacante.example');
    esperarErrorUniforme(res, 403, 'origen_no_permitido');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('PR-12-004 · un cuerpo mayor a 100 KB responde 413 con el formato uniforme [S7, Q6, RS-11]', async () => {
    const { app } = crearAppPrueba();
    const grande = JSON.stringify({ relleno: 'x'.repeat(101 * 1024) });
    const res = await request(app).post('/api/v1/salud').set('Content-Type', 'application/json').send(grande);
    esperarErrorUniforme(res, 413, 'carga_demasiado_grande');
  });

  it('PR-12-005 · un JSON malformado responde 400 json_invalido [Q6, RS-08]', async () => {
    const { app } = crearAppPrueba();
    const res = await request(app).post('/api/v1/salud').set('Content-Type', 'application/json').send('{"a":');
    esperarErrorUniforme(res, 400, 'json_invalido');
  });

  it('PR-12-006 · una ruta inexistente responde 404 con referencia igual al X-Correlation-Id [Q6]', async () => {
    const { app } = crearAppPrueba();
    const res = await request(app).get('/api/v1/no-existe');
    esperarErrorUniforme(res, 404, 'ruta_no_encontrada');
    expect(res.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('PR-12-007 · un X-Correlation-Id válido se respeta y uno inválido se reemplaza [Q6, RS-22]', async () => {
    const { app } = crearAppPrueba();
    const propio = await request(app).get('/api/v1/salud').set('X-Correlation-Id', 'cliente-abc-12345');
    expect(propio.headers['x-correlation-id']).toBe('cliente-abc-12345');

    for (const invalido of ['corto', '<script>alert(1)</script>', 'a'.repeat(65), 'id con espacios "x":1']) {
      const res = await request(app).get('/api/v1/salud').set('X-Correlation-Id', invalido);
      expect(res.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it('PR-12-008 · un error no controlado responde 500 genérico sin traza; la traza queda en el log con la misma referencia [S16, RS-22, Q6]', async () => {
    const { app, lineasLog } = crearAppPrueba({
      http: {},
      casos: {
        consultar: async () => {
          throw new Error('fallo interno: SELECT * FROM usuario WHERE CANARIO-sql');
        },
      },
    });
    const res = await request(app).get('/api/v1/salud');
    esperarErrorUniforme(res, 500, 'error_interno');
    expect(res.body.error.mensaje).toBe('Ocurrió un error interno');
    expect(JSON.stringify(res.body)).not.toMatch(/CANARIO|SELECT|stack|at .*\.ts/);
    expect(Object.keys(res.body.error).sort()).toEqual(['codigo', 'mensaje', 'referencia']);

    const linea = lineasLog().find((l) => l.mensaje === 'error no controlado');
    expect(linea?.correlationId).toBe(res.body.error.referencia);
    expect(JSON.stringify(linea?.err)).toContain('stack');
  });

  it('PR-12-009 · al superar el límite global por IP responde 429 con cabeceras RateLimit y lo registra como auditoría [RS-12, Q6]', async () => {
    const { app, lineasLog } = crearAppPrueba({ http: { limiteGlobalPorMinuto: 3 } });
    for (let i = 0; i < 3; i++) {
      expect((await request(app).get('/api/v1/salud')).status).toBe(200);
    }
    const res = await request(app).get('/api/v1/salud');
    esperarErrorUniforme(res, 429, 'limite_excedido');
    expect(res.headers['ratelimit-policy']).toBeDefined();
    expect(lineasLog().some((l) => l.tipo === 'auditoria' && l.estado === 429)).toBe(true);
  });

  it('PR-12-010 · un canario de token, contraseña, documento o tarjeta no aparece en los logs [S16, RS-22]', async () => {
    const { app, logger, textoLog } = crearAppPrueba();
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

    const log = textoLog();
    expect(log).toContain('[redactado]');
    expect(log).not.toMatch(/CANARIO|4111111111111111/);
  });
});
