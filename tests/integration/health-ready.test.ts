import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createContainer } from '../../src/composition/container.js';
import { realConfig } from '../support/real-env.js';

describe('salud contra Supabase real', () => {
  it('PR-12-022 · /salud/listo responde 200 con Supabase Auth del proyecto real alcanzable [RS-22]', async () => {
    const container = createContainer(realConfig());
    try {
      const res = await request(createApp(container)).get('/api/v1/salud/listo');
      expect(res.status).toBe(200);
      expect(res.body.componentes.auth).toBe('ok');
    } finally {
      await container.close();
    }
  });

  it('PR-13-024 · /salud/listo incluye la base de datos real y responde ok [RS-22, RS-14]', async () => {
    const container = createContainer(realConfig());
    try {
      const res = await request(createApp(container)).get('/api/v1/salud/listo');
      expect(res.body.componentes).toEqual({ base_datos: 'ok', auth: 'ok' });
    } finally {
      await container.close();
    }
  });
});
