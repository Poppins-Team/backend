import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount, TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** CO-5 (OC-1): parámetros generales contra Supabase real. Lo que se cambia aquí se restaura al terminar. */
let run: TestRunContext;
let container: Container;
let app: Express;
let original: { clave: string; valor: string | null }[];

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
  // La primera lectura siembra la tabla con el .env si estaba vacía.
  await container.cases.admin.settings.current();
  original = (await run.pool.query<{ clave: string; valor: string | null }>('select clave, valor from interno.parametro order by clave')).rows;
}, 60_000);

afterAll(async () => {
  // Lo que probó esta corrida no puede quedar como parámetro real: se devuelven los valores de antes.
  for (const o of original ?? []) await run.pool.query('update interno.parametro set valor = $2 where clave = $1', [o.clave, o.valor]);
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const itbisOf = async () => Number((await run.pool.query<{ valor: string }>("select valor from interno.parametro where clave = 'itbis'")).rows[0]!.valor);

async function book(household: TestHousehold) {
  const company = await run.factory.certifiedCompany();
  const category = await run.factory.category();
  await run.factory.offerService(company, category, 200_000);
  const slot = await run.factory.slot(company);
  const res = await request(app).post(api('/hogar/reservas')).set(await bearer(household)).set('Idempotency-Key', randomUUID())
    .send({ idEmpresa: company.companyId, idCategoria: category, idCupo: slot.slotId, idDireccion: household.addressId });
  if (res.status === 201) run.registry.addRow('public.reserva', res.body.idReserva);
  return res;
}

describe('parámetros generales contra Supabase real', () => {
  it('PR-105-007 · cualquier nivel lee los parámetros; solo el superadmin los edita (sesión sensible); valores inválidos → 400; el cambio queda en la bitácora [DC-9, S2, S15, A3, A4]', async () => {
    const levels = ['superadmin', 'operaciones', 'soporte', 'finanzas'] as const;
    for (const level of levels) {
      const res = await request(app).get(api('/admin/configuracion')).set(await bearer(await run.factory.admin(level)));
      expect(res.status, level).toBe(200);
      expect(res.body).toMatchObject({
        comisionPorDefecto: expect.any(Number), itbis: expect.any(Number), penalidadConfirmada: expect.any(Number),
        penalidadEnCamino: expect.any(Number), toleranciaPuntualidadMinutos: expect.any(Number), slaHoras: expect.any(Object),
      });
    }
    expect((await request(app).get(api('/admin/configuracion')).set(await bearer(await run.factory.household()))).status).toBe(403);

    const operations = await bearer(await run.factory.admin('operaciones'));
    expect((await request(app).patch(api('/admin/configuracion')).set(operations).send({ itbis: 16 })).status).toBe(403);

    const superadmin = await run.factory.admin('superadmin');
    const h = await bearer(superadmin);
    for (const body of [{}, { itbis: 101 }, { itbis: -1 }, { toleranciaPuntualidadMinutos: 5.5 }, { slaHoras: { alta: 0 } }, { slaHoras: {} }, { otro: 1 }]) {
      expect((await request(app).patch(api('/admin/configuracion')).set(h).send(body)).status, JSON.stringify(body)).toBe(400);
    }
    const before = await itbisOf();
    const changed = await request(app).patch(api('/admin/configuracion')).set(h).send({ itbis: 16, slaHoras: { alta: 24 } });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ itbis: 16, slaHoras: { alta: 24 } });
    expect(await itbisOf()).toBe(16);
    const saved = (await run.pool.query<{ id_administrador: string }>("select id_administrador from interno.parametro where clave = 'itbis'")).rows[0]!;
    expect(saved.id_administrador).toBe(superadmin.profileId);
    const audit = (await run.pool.query<{ valor_anterior: string | null; valor_nuevo: string | null }>(
      "select valor_anterior, valor_nuevo from public.bitacora_auditoria where id_administrador = $1 and accion = 'cambiar_parametro' and valor_nuevo = '16'", [superadmin.profileId])).rows;
    if (before !== 16) expect(audit).toEqual([{ valor_anterior: String(before), valor_nuevo: '16' }]);
    const log = await request(app).get(api('/admin/bitacora')).query({ accion: 'cambiar_parametro', idAdministrador: superadmin.profileId }).set(h);
    expect(log.status).toBe(200);
    expect(log.body.elementos[0]).toMatchObject({ accion: 'cambiar_parametro', entidad: 'parametro', valorNuevo: expect.any(String) });
  }, 180_000);

  it('PR-105-008 · cambiar el ITBIS afecta solo a las reservas nuevas: la anterior conserva su ITBIS congelado [DC-9, DC-1]', async () => {
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    await request(app).patch(api('/admin/configuracion')).set(superadmin).send({ itbis: 18 });
    const household = await run.factory.household();
    const first = await book(household);
    expect(first.status).toBe(201);
    expect(first.body.desglose).toMatchObject({ subtotalCentavos: 200_000, itbisCentavos: 36_000, totalCentavos: 236_000 });

    expect((await request(app).patch(api('/admin/configuracion')).set(superadmin).send({ itbis: 16 })).status).toBe(200);
    const second = await book(household);
    expect(second.status).toBe(201);
    expect(second.body.desglose).toMatchObject({ itbisCentavos: 32_000, totalCentavos: 232_000 });

    const again = await request(app).get(api(`/hogar/reservas/${first.body.idReserva}`)).set(await bearer(household));
    expect(again.body.desglose).toMatchObject({ itbisCentavos: 36_000, totalCentavos: 236_000 });
  }, 180_000);
});
