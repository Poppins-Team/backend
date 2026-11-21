import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { crearApp } from '../../src/app.js';
import { crearContenedor } from '../../src/composicion/contenedor.js';

describe('salud-api', () => {
  it('PR-11-016 · GET /api/v1/salud responde 200 con estado ok y sin X-Powered-By [A1]', async () => {
    const app = crearApp(crearContenedor().casos);
    const response = await request(app).get('/api/v1/salud');

    expect(response.status).toBe(200);
    expect(response.body.estado).toBe('ok');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('PR-11-017 · una ruta inexistente no expone X-Powered-By [A1]', async () => {
    const app = crearApp(crearContenedor().casos);
    const response = await request(app).get('/api/v1/inexistente');

    expect(response.status).toBe(404);
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
