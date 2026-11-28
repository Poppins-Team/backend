import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Notificaciones de punta a punta contra Supabase real (CP7.1, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Las notificaciones de los perfiles de la corrida (se borran también en cascada con el perfil).
  const households = run.registry.rows('public.usuario');
  const managers = run.registry.rows('public.responsable_empresa');
  for (const r of (await run.pool.query<{ id: string }>(
    'select id_notificacion as id from public.notificacion where id_usuario = any($1::uuid[]) or id_responsable = any($2::uuid[])', [households, managers])).rows) {
    run.registry.addRow('public.notificacion', r.id);
  }
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const rowsFor = async (column: 'id_usuario' | 'id_responsable', id: string) => (await run.pool.query<{ tipo_evento: string; estado_envio: string | null; mensaje: string }>(
  `select tipo_evento, estado_envio, mensaje from public.notificacion where ${column} = $1 order by fecha_creacion`, [id])).rows;

describe('notificaciones contra Supabase real', () => {
  it('PR-71-006 · con el tipo silenciado la notificación del hogar existe con estado silenciado; el responsable la recibe; desactivar un tipo no altera los demás [RF-09, CP7.1]', async () => {
    const booking = await run.factory.booking('confirmada');
    const company = (await run.pool.query<{ id_responsable: string }>(
      'select re.id_responsable from public.responsable_empresa re join public.reserva r on r.id_empresa = re.id_empresa where r.id_reserva = $1', [booking.bookingId])).rows[0]!;
    await run.pool.query(
      "insert into public.preferencia_notificacion (id_usuario, tipo_evento_notificacion, activo) values ($1, 'reserva_confirmada', false)", [booking.householdProfileId]);

    await container.internal.notify({ eventType: 'reserva_confirmada', aggregate: 'reserva', aggregateId: booking.bookingId, payload: {} });
    await container.internal.notify({ eventType: 'pago_procesado', aggregate: 'reserva', aggregateId: booking.bookingId, payload: {} });

    expect(await rowsFor('id_usuario', booking.householdProfileId)).toEqual([
      { tipo_evento: 'reserva_confirmada', estado_envio: 'silenciado', mensaje: expect.stringContaining(booking.code) },
      { tipo_evento: 'pago_procesado', estado_envio: 'sin_canal', mensaje: expect.stringContaining(booking.code) },
    ]);
    expect(await rowsFor('id_responsable', company.id_responsable)).toEqual([
      { tipo_evento: 'reserva_confirmada', estado_envio: 'sin_canal', mensaje: expect.any(String) },
    ]);
  }, 180_000);

  it('PR-71-007 · el hogar lista las suyas (no leídas primero), marca una como leída y las demás de golpe; la de otro es 404; el texto no lleva montos ni la dirección [RS-07, RS-17, S3]', async () => {
    const household = await run.factory.household();
    const booking = await run.factory.booking('confirmada', { household, priceCents: 175_000 });
    await container.internal.notify({ eventType: 'reserva_confirmada', aggregate: 'reserva', aggregateId: booking.bookingId, payload: {} });
    await container.internal.notify({ eventType: 'reembolso_procesado', aggregate: 'reserva', aggregateId: booking.bookingId, payload: { montoCentavos: 175_000 } });
    const h = await bearer(household);

    const list = await request(app).get(api('/notificaciones')).set(h);
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 2, sinLeer: 2 });
    for (const n of list.body.elementos as { mensaje: string }[]) {
      expect(n.mensaje).not.toMatch(/175000|1750|1\.750|RD\$|Calle de Prueba/);
    }
    const first: string = list.body.elementos[0].idNotificacion;
    expect((await request(app).patch(api(`/notificaciones/${first}/leida`)).set(h)).status).toBe(204);
    const after = await request(app).get(api('/notificaciones')).set(h);
    expect(after.body.sinLeer).toBe(1);
    expect(after.body.elementos[1].idNotificacion).toBe(first);

    const other = await run.factory.household();
    expect((await request(app).patch(api(`/notificaciones/${first}/leida`)).set(await bearer(other))).status).toBe(404);
    expect((await request(app).post(api('/notificaciones/leer-todas')).set(h)).body).toEqual({ actualizadas: 1 });
  }, 180_000);
});
