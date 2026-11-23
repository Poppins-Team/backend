import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { crearAppPrueba } from '../support/http/test-app.js';

// CP1.2: estas pruebas pasan a construir la app con `crearAppPrueba` porque `crearApp` ahora recibe
// configuración HTTP y logger. Lo que verifican no cambió.
describe('salud', () => {
  it('PR-11-016 · GET /api/v1/salud responde 200 con estado ok y sin X-Powered-By [A1]', async () => {
    const { app } = crearAppPrueba();
    const res = await request(app).get('/api/v1/salud');
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('ok');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('PR-11-017 · una ruta inexistente no expone X-Powered-By [A1]', async () => {
    const { app } = crearAppPrueba();
    const res = await request(app).get('/api/v1/no-existe');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('PR-12-011 · /salud/listo responde 200 si las dependencias responden y 503 con el detalle si no [RS-22]', async () => {
    const bien = crearAppPrueba();
    const ok = await request(bien.app).get('/api/v1/salud/listo');
    expect(ok.status).toBe(200);

    const mal = crearAppPrueba({
      casos: {
        consultarPreparacion: async () => ({ estado: 'degradado', componentes: { auth: 'falla' }, fecha: '2026-01-01T00:00:00.000Z' }),
      },
    });
    const res = await request(mal.app).get('/api/v1/salud/listo');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ estado: 'degradado', componentes: { auth: 'falla' }, fecha: '2026-01-01T00:00:00.000Z' });
  });
});
