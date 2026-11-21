import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { crearApp } from '../../src/app.js';
import { crearContenedor } from '../../src/composicion/contenedor.js';
import { configuracionReal } from '../apoyo/entorno-real.js';

describe('salud contra Supabase real', () => {
  it('PR-12-022 · /salud/listo responde 200 con Supabase Auth del proyecto real alcanzable [RS-22]', async () => {
    const contenedor = crearContenedor(configuracionReal());
    try {
      const res = await request(crearApp(contenedor)).get('/api/v1/salud/listo');
      expect(res.status).toBe(200);
      expect(res.body.componentes.auth).toBe('ok');
    } finally {
      await contenedor.cerrar();
    }
  });

  it('PR-13-024 · /salud/listo incluye la base de datos real y responde ok [RS-22, RS-14]', async () => {
    const contenedor = crearContenedor(configuracionReal());
    try {
      const res = await request(crearApp(contenedor)).get('/api/v1/salud/listo');
      expect(res.body.componentes).toEqual({ base_datos: 'ok', auth: 'ok' });
    } finally {
      await contenedor.cerrar();
    }
  });
});
