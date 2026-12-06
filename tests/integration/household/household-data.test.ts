import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Datos del hogar de punta a punta con la app real (CP3.2). Lo que crea la API se anota para la limpieza. */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  await container?.close();
  await run.finish();
}, 120_000);

async function as(household: TestHousehold) {
  const token = (await run.factory.session(household)).accessToken;
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  return {
    get: (path: string) => auth(request(app).get(`/api/v1${path}`)),
    post: (path: string, body: object) => auth(request(app).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => auth(request(app).patch(`/api/v1${path}`)).send(body),
    put: (path: string, body: object) => auth(request(app).put(`/api/v1${path}`)).send(body),
    delete: (path: string) => auth(request(app).delete(`/api/v1${path}`)),
  };
}

describe('datos del hogar contra Supabase real', () => {
  it('PR-32-004 · direcciones y teléfonos: una sola principal, marcar otra desmarca la anterior, borrar la principal promueve otra; lo ajeno es 404 [S3, RS-07, CP3.2]', async () => {
    const owner = await run.factory.household();
    const intruder = await run.factory.household();
    const me = await as(owner);
    const other = await as(intruder);

    const created = await me.post('/hogar/direcciones', { alias: 'Trabajo', calle: 'Av. 27 #10', sector: 'Naco', ciudad: 'Santo Domingo' });
    expect(created.status).toBe(201);
    run.registry.addRow('public.direccion', created.body.idDireccion);
    expect(created.body.principal).toBe(false);

    await me.patch(`/hogar/direcciones/${created.body.idDireccion}`, { principal: true }).expect(200);
    let list = (await me.get('/hogar/direcciones')).body.elementos as { idDireccion: string; principal: boolean }[];
    expect(list.filter((a) => a.principal).map((a) => a.idDireccion)).toEqual([created.body.idDireccion]);

    await me.delete(`/hogar/direcciones/${created.body.idDireccion}`).expect(204);
    list = (await me.get('/hogar/direcciones')).body.elementos;
    expect(list.map((a) => [a.idDireccion, a.principal])).toEqual([[owner.addressId, true]]);

    // Propiedad (S3): el otro hogar no ve, ni cambia, ni borra lo ajeno.
    for (const res of [
      await other.get(`/hogar/direcciones/${owner.addressId}`),
      await other.patch(`/hogar/direcciones/${owner.addressId}`, { alias: 'Robada' }),
      await other.delete(`/hogar/direcciones/${owner.addressId}`),
    ]) expect(res.status).toBe(404);

    const phone = await me.post('/hogar/telefonos', { numero: '809-555-0101', tipo: 'movil' });
    expect(phone.status).toBe(201);
    run.registry.addRow('public.telefono_usuario', phone.body.idTelefono);
    expect(phone.body.principal).toBe(true);
    const second = await me.post('/hogar/telefonos', { numero: '809-555-0102', tipo: 'casa', principal: true });
    run.registry.addRow('public.telefono_usuario', second.body.idTelefono);
    const phones = (await me.get('/hogar/telefonos')).body.elementos as { idTelefono: string; principal: boolean }[];
    expect(phones.filter((p) => p.principal).map((p) => p.idTelefono)).toEqual([second.body.idTelefono]);
    // PB-26 · DEC-12: máximo 5 teléfonos.
    for (const n of ['03', '04', '05']) {
      const added = await me.post('/hogar/telefonos', { numero: `809-555-01${n}`, tipo: 'movil' });
      expect(added.status).toBe(201);
      run.registry.addRow('public.telefono_usuario', added.body.idTelefono);
    }
    const sixth = await me.post('/hogar/telefonos', { numero: '809-555-0106', tipo: 'movil' });
    expect(sixth.status).toBe(409);
    expect(sixth.body.error.codigo).toBe('phone_limit');
    expect((await other.get(`/hogar/telefonos/${phone.body.idTelefono}`)).status).toBe(404);
  }, 120_000);

  it('PR-32-005 · métodos de pago: alta con el token de la tokenización simulada; en la base token y dígitos van cifrados; el token nunca sale y los dígitos solo los ve su dueño [S10, RN-08, RS-15, S3]', async () => {
    const owner = await run.factory.household();
    const intruder = await run.factory.household();
    const me = await as(owner);
    const other = await as(intruder);

    const tokenized = await request(app).get('/api/v1/pasarela-simulada/tokenizar').query({ ultimos: '4242' });
    expect(tokenized.status).toBe(200);
    const { token } = tokenized.body as { token: string };

    expect((await me.post('/hogar/metodos-pago', { tipo: 'tarjeta_credito', token, ultimosDigitos: '0000' })).body.error.codigo).toBe('token_mismatch');
    expect((await me.post('/hogar/metodos-pago', { tipo: 'tarjeta_credito', token: 'tok_sim_inventado000000000', ultimosDigitos: '4242' })).body.error.codigo).toBe('invalid_token');
    expect((await me.post('/hogar/metodos-pago', { tipo: 'tarjeta_credito', numero: '4242424242424242', ultimosDigitos: '4242' })).status).toBe(400);

    const created = await me.post('/hogar/metodos-pago', { tipo: 'tarjeta_credito', token, ultimosDigitos: '4242', vencimiento: '12/29' });
    expect(created.status).toBe(201);
    run.registry.addRow('public.metodo_pago', created.body.idMetodoPago);
    expect(created.body).toMatchObject({ tipo: 'tarjeta_credito', ultimosDigitos: '4242', vencimiento: '12/29', predeterminado: true });
    expect(JSON.stringify(created.body)).not.toContain(token);

    const stored = (await run.pool.query<{ token_pasarela: string; ultimos_digitos: string }>(
      'select token_pasarela, ultimos_digitos from public.metodo_pago where id_metodo_pago = $1', [created.body.idMetodoPago])).rows[0]!;
    expect(stored.token_pasarela.startsWith('v1:')).toBe(true);
    expect(stored.token_pasarela).not.toContain(token);
    expect(stored.ultimos_digitos.startsWith('v1:')).toBe(true);
    expect(stored.ultimos_digitos).not.toContain('4242');

    const list = await me.get('/hogar/metodos-pago');
    expect(JSON.stringify(list.body)).not.toContain(token);
    expect((await other.get('/hogar/metodos-pago')).body.elementos).toEqual([]);
    expect((await other.get(`/hogar/metodos-pago/${created.body.idMetodoPago}`)).status).toBe(404);
    expect((await other.delete(`/hogar/metodos-pago/${created.body.idMetodoPago}`)).status).toBe(404);
    await me.delete(`/hogar/metodos-pago/${created.body.idMetodoPago}`).expect(204);
  }, 120_000);

  it('PR-32-006 · preferencias: los 13 tipos empiezan activos; desactivar uno no cambia los demás [§7.3, RF-09]', async () => {
    const me = await as(await run.factory.household());
    const initial = (await me.get('/hogar/preferencias-notificacion')).body.elementos as { tipo: string; activo: boolean }[];
    expect(initial).toHaveLength(13);
    expect(initial.every((p) => p.activo)).toBe(true);

    const updated = await me.put('/hogar/preferencias-notificacion', { preferencias: [{ tipo: 'pago_procesado', activo: false }] });
    expect(updated.status).toBe(200);
    const after = updated.body.elementos as { tipo: string; activo: boolean }[];
    expect(after.filter((p) => !p.activo).map((p) => p.tipo)).toEqual(['pago_procesado']);
    expect((await me.put('/hogar/preferencias-notificacion', { preferencias: [{ tipo: 'pago_procesado', activo: true }, { tipo: 'pago_procesado', activo: false }] })).status).toBe(400);
  }, 120_000);
});
