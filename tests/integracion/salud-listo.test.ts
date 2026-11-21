import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { crearApp } from '../../src/app.js';
import { crearContenedor } from '../../src/composicion/contenedor.js';
import { configuracionReal } from '../apoyo/entorno-real.js';

describe('salud contra Supabase real', () => {
  it('PR-12-022 · /salud/listo responde 200 con Supabase Auth del proyecto real alcanzable [RS-22]', async () => {
    const app = crearApp(crearContenedor(configuracionReal()));
    const res = await request(app).get('/api/v1/salud/listo');
    expect(res.status).toBe(200);
    expect(res.body.componentes.auth).toBe('ok');
  });
});
