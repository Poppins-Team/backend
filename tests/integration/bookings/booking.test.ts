import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import { percentOf } from '../../../src/shared/money.js';
import type { TestCompany, TestHousehold, TestSlot } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Agendar de punta a punta con la app real (CP3.3, "Completo cuando"). */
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
}, 180_000);

interface Offer { company: TestCompany; category: string; addon: string; slot: TestSlot }

async function offer(capacity = 3): Promise<Offer> {
  const company = await run.factory.certifiedCompany();
  const category = await run.factory.category();
  await run.factory.offerService(company, category, 150_000);
  const addon = await run.factory.addon();
  await run.factory.offerAddon(company, addon, 50_000);
  const slot = await run.factory.slot(company, { capacity });
  return { company, category, addon, slot };
}

async function book(household: TestHousehold, o: Offer, extra: Record<string, unknown> = {}, key = randomUUID()) {
  const token = (await run.factory.session(household)).accessToken;
  const res = await request(app).post('/api/v1/hogar/reservas').set('Authorization', `Bearer ${token}`).set('Idempotency-Key', key)
    .send({ idEmpresa: o.company.companyId, idCategoria: o.category, idCupo: o.slot.slotId, idDireccion: household.addressId, adicionales: [o.addon], ...extra });
  if (res.status === 201) run.registry.addRow('public.reserva', res.body.idReserva);
  return res;
}

const occupied = async (slotId: string) => (await run.pool.query<{ cupos_ocupados: number }>('select cupos_ocupados from public.cupo where id_cupo = $1', [slotId])).rows[0]!.cupos_ocupados;

describe('agendar contra Supabase real', () => {
  it('PR-33-005 · agendar deja la reserva agendada con el precio calculado en el servidor, la dirección congelada, la fecha del cupo y 25 minutos para pagar; un cambio de tarifa posterior no la altera [RF-04, RN-07, D-35]', async () => {
    const o = await offer();
    const household = await run.factory.household();
    // OC-1 DC-1: el ITBIS (18 % por defecto) sale de la configuración y se redondea a favor del negocio.
    const itbis = percentOf(200_000, run.config.business.itbisRate, 'arriba');
    const res = await book(household, o, { cantidadHabitaciones: 3, notas: 'Tocar el timbre' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      estado: 'agendada', codigo: expect.stringMatching(/^PP-[0-9A-Z]{6}$/), fechaHora: o.slot.startsAt.toISOString(),
      direccion: { calle: household.address.street, sector: household.address.sector, ciudad: household.address.city },
      cantidadHabitaciones: 3, notas: 'Tocar el timbre',
      desglose: { precioCategoriaCentavos: 150_000, subtotalAdicionalesCentavos: 50_000, subtotalCentavos: 200_000, itbisCentavos: itbis, totalCentavos: 200_000 + itbis },
    });
    const created = new Date(res.body.fechaCreacion).getTime();
    expect(new Date(res.body.venceEn).getTime() - created).toBe(25 * 60_000);
    expect(await occupied(o.slot.slotId)).toBe(1);

    await run.pool.query('update public.servicio_empresa set precio = 999.00 where id_empresa = $1 and id_categoria = $2', [o.company.companyId, o.category]);
    await run.pool.query("update public.direccion set calle = 'Otra calle' where id_direccion = $1", [household.addressId]);
    const token = (await run.factory.session(household)).accessToken;
    const detail = await request(app).get(`/api/v1/hogar/reservas/${res.body.idReserva}`).set('Authorization', `Bearer ${token}`);
    expect(detail.body.desglose.totalCentavos).toBe(200_000 + itbis);
    expect(detail.body.direccion.calle).toBe(household.address.street);
  }, 120_000);

  it('PR-33-006 · concurrencia: 8 hogares a la vez por el último cupo → exactamente 1 reserva y 7 respuestas 409; cupos_ocupados queda igual a la capacidad [RN-10, RS-13, S9]', async () => {
    const o = await offer(1);
    const households = await Promise.all(Array.from({ length: 8 }, () => run.factory.household()));
    for (const h of households) await run.factory.session(h); // sesiones antes de la carrera
    const results = await Promise.all(households.map((h) => book(h, o)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
    for (const r of results.filter((x) => x.status === 409)) expect(r.body.error.codigo).toBe('slot_unavailable');
    expect(await occupied(o.slot.slotId)).toBe(1);
  }, 180_000);

  it('PR-33-007 · la misma Idempotency-Key (en serie o en paralelo) crea una sola reserva y devuelve la misma; con otro cuerpo es 409 [RN-09, RS-20]', async () => {
    const o = await offer(5);
    const household = await run.factory.household();
    const key = randomUUID();
    const [a, b] = await Promise.all([book(household, o, {}, key), book(household, o, {}, key)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.idReserva).toBe(b.body.idReserva);
    const again = await book(household, o, {}, key);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.idReserva).toBe(a.body.idReserva);
    expect((await run.pool.query('select count(*)::int as n from public.reserva where id_usuario = $1', [household.profileId])).rows[0]).toEqual({ n: 1 });
    expect(await occupied(o.slot.slotId)).toBe(1);
    expect((await book(household, o, { notas: 'distinto' }, key)).body.error.codigo).toBe('idempotency_mismatch');
  }, 120_000);

  it('PR-33-008 · un precio mandado por el cliente → 400; sin Idempotency-Key → 400; dirección ajena → 404; empresa suspendida → 409; otro hogar no ve la reserva [S5, RN-07, RS-07, S3]', async () => {
    const o = await offer();
    const household = await run.factory.household();
    const intruder = await run.factory.household();
    expect((await book(household, o, { precioTotal: 1 })).status).toBe(400);
    expect((await book(household, o, { desglose: { totalCentavos: 1 } })).status).toBe(400);
    const token = (await run.factory.session(household)).accessToken;
    const noKey = await request(app).post('/api/v1/hogar/reservas').set('Authorization', `Bearer ${token}`)
      .send({ idEmpresa: o.company.companyId, idCategoria: o.category, idCupo: o.slot.slotId, idDireccion: household.addressId });
    expect(noKey.body.error.codigo).toBe('idempotency_key_required');
    expect((await book(household, o, { idDireccion: intruder.addressId })).status).toBe(404);

    const created = await book(household, o);
    expect(created.status).toBe(201);
    const intruderToken = (await run.factory.session(intruder)).accessToken;
    expect((await request(app).get(`/api/v1/hogar/reservas/${created.body.idReserva}`).set('Authorization', `Bearer ${intruderToken}`)).status).toBe(404);
    expect((await request(app).get('/api/v1/hogar/reservas').set('Authorization', `Bearer ${intruderToken}`)).body.total).toBe(0);
    const mine = await request(app).get('/api/v1/hogar/reservas').query({ estado: 'agendada' }).set('Authorization', `Bearer ${token}`);
    expect(mine.body.elementos.map((b: { idReserva: string }) => b.idReserva)).toEqual([created.body.idReserva]);

    await run.factory.setCompanyStatus(o.company, 'suspendida');
    expect((await book(household, o)).body.error.codigo).toBe('service_unavailable');
  }, 120_000);
});
