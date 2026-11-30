import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createHouseholdDataService } from '../../../src/application/identity/household-data.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { GeocodingService } from '../../../src/domain/identity/ports.js';
import { PgUnitOfWork } from '../../../src/infrastructure/db/unit-of-work.pg.js';
import { HouseholdDataPg } from '../../../src/infrastructure/repositories/identity/household-data.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** CO-8 (OC-1): coordenadas de la dirección, geocodificación y ETA contra Supabase real (requiere M-008 aplicada). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que crearon las acciones en campo y el agendado: hitos y eventos de la outbox.
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', [bookings])).rows) run.registry.addRow('public.seguimiento', r.id);
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const PIN = { latitud: 18.4861, longitud: -69.9312 };
const api = (path: string) => `/api/v1${path}`;
const auth = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const stored = async (addressId: string) => (await run.pool.query<{ latitud: string | null; longitud: string | null }>(
  'select latitud, longitud from public.direccion where id_direccion = $1', [addressId])).rows[0]!;

describe('coordenadas de la dirección', () => {
  it('PR-108-008 · POST y PATCH /hogar/direcciones aceptan latitud y longitud juntas dentro de República Dominicana; solas, fuera del rango o como lat/lng dan 400; null las borra [CO-8, DC-7, RN-13]', async () => {
    const household = await run.factory.household();
    const h = await auth(household);
    const created = await request(app).post(api('/hogar/direcciones')).set(h).send({ calle: 'Calle 5 #7', sector: 'Naco', ciudad: 'Santo Domingo', ...PIN });
    expect(created.status).toBe(201);
    run.registry.addRow('public.direccion', created.body.idDireccion);
    expect(created.body).toMatchObject(PIN);
    expect(await stored(created.body.idDireccion)).toEqual({ latitud: '18.486100', longitud: '-69.931200' });

    const noPin = await request(app).post(api('/hogar/direcciones')).set(h).send({ calle: 'Calle 6', sector: 'Naco', ciudad: 'Santo Domingo' });
    expect(noPin.status).toBe(201);
    run.registry.addRow('public.direccion', noPin.body.idDireccion);
    // Sin llave de Google la dirección queda sin coordenadas; con ella, el servidor las pone.
    if (!run.config.maps) expect(noPin.body).toMatchObject({ latitud: null, longitud: null });

    const bad = (body: Record<string, unknown>) => request(app).post(api('/hogar/direcciones')).set(h).send({ calle: 'Calle 7', sector: 'Naco', ciudad: 'Santo Domingo', ...body });
    expect((await bad({ latitud: 18.5 })).status).toBe(400);
    expect((await bad({ longitud: -69.9 })).status).toBe(400);
    expect((await bad({ latitud: 40.7, longitud: -74 })).status).toBe(400);
    expect((await bad({ latitud: 16, longitud: -69.9 })).status).toBe(400);
    expect((await bad({ latitud: 'x', longitud: -69.9 })).status).toBe(400);
    expect((await bad({ lat: 18.5, lng: -69.9 })).status).toBe(400); // el guardia de ubicación sigue activo (RN-13)
    expect((await bad({ ubicacion: { latitud: 18.5 } })).status).toBe(400);

    const id = created.body.idDireccion;
    const moved = await request(app).patch(api(`/hogar/direcciones/${id}`)).set(h).send({ latitud: 18.47, longitud: -69.89 });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ latitud: 18.47, longitud: -69.89 });
    expect((await request(app).patch(api(`/hogar/direcciones/${id}`)).set(h).send({ latitud: 18.4 })).status).toBe(400);
    expect((await request(app).patch(api(`/hogar/direcciones/${id}`)).set(h).send({ latitud: null, longitud: 1 })).status).toBe(400);
    const cleared = await request(app).patch(api(`/hogar/direcciones/${id}`)).set(h).send({ latitud: null, longitud: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ latitud: null, longitud: null });
    expect(await stored(id)).toEqual({ latitud: null, longitud: null });
    expect((await request(app).get(api(`/hogar/direcciones/${id}`)).set(await auth(await run.factory.household()))).status).toBe(404);
  }, 180_000);

  it('PR-108-009 · con el repositorio real y un doble de Google una dirección sin pin se guarda geocodificada; si el servicio falla se guarda sin coordenadas; al cambiar la calle se geocodifica de nuevo [CO-8, DC-7]', async () => {
    const household = await run.factory.household();
    const actor = { authId: household.authId, profileId: household.profileId, role: 'hogar' } as ActorContext;
    let answer: { latitude: number; longitude: number } | null = { latitude: 18.5, longitude: -69.9 };
    const geocoding: GeocodingService = { geocode: async () => answer, reverse: async () => null };
    const service = createHouseholdDataService({ data: new HouseholdDataPg(run.pool), unitOfWork: new PgUnitOfWork(run.pool), geocoding });

    const geocoded = await service.addAddress(actor, { street: 'Calle 8', sector: 'Piantini', city: 'Santo Domingo' });
    run.registry.addRow('public.direccion', geocoded.addressId);
    expect(await stored(geocoded.addressId)).toEqual({ latitud: '18.500000', longitud: '-69.900000' });

    answer = null;
    const without = await service.addAddress(actor, { street: 'Calle 9', sector: 'Piantini', city: 'Santo Domingo' });
    run.registry.addRow('public.direccion', without.addressId);
    expect(await stored(without.addressId)).toEqual({ latitud: null, longitud: null });

    answer = { latitude: 18.6, longitude: -69.8 };
    await service.updateAddress(actor, without.addressId, { street: 'Calle 10' });
    expect(await stored(without.addressId)).toEqual({ latitud: '18.600000', longitud: '-69.800000' });
    answer = null;
    await service.updateAddress(actor, without.addressId, { sector: 'Naco' });
    expect(await stored(without.addressId)).toEqual({ latitud: null, longitud: null });
  }, 180_000);

  it('PR-108-010 · al agendar las coordenadas se congelan en la reserva y el hogar las ve en su detalle; cambiar el pin de la dirección después no la altera [CO-8, DC-7]', async () => {
    const household = await run.factory.household();
    await run.pool.query('update public.direccion set latitud = 18.4861, longitud = -69.9312 where id_direccion = $1', [household.addressId]);
    const company = await run.factory.certifiedCompany();
    const category = await run.factory.category();
    await run.factory.offerService(company, category, 150_000);
    const slot = await run.factory.slot(company, { capacity: 2 });
    const h = await auth(household);

    const res = await request(app).post(api('/hogar/reservas')).set(h).set('Idempotency-Key', randomUUID())
      .send({ idEmpresa: company.companyId, idCategoria: category, idCupo: slot.slotId, idDireccion: household.addressId });
    expect(res.status).toBe(201);
    run.registry.addRow('public.reserva', res.body.idReserva);
    expect(res.body.direccion).toMatchObject(PIN);
    const frozen = await run.pool.query('select direccion_latitud, direccion_longitud from public.reserva where id_reserva = $1', [res.body.idReserva]);
    expect(frozen.rows[0]).toEqual({ direccion_latitud: '18.486100', direccion_longitud: '-69.931200' });

    await run.pool.query('update public.direccion set latitud = 19.0, longitud = -70.0 where id_direccion = $1', [household.addressId]);
    const detail = await request(app).get(api(`/hogar/reservas/${res.body.idReserva}`)).set(h);
    expect(detail.body.direccion).toMatchObject(PIN);
  }, 180_000);

  it('PR-108-011 · la empresa y el personal reciben las coordenadas solo con la dirección completa (desde confirmada; una cancelada las oculta); la base rechaza una sola coordenada o un punto fuera de RD [CO-8, DC-7, RS-18]', async () => {
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const live = await run.factory.booking('confirmada', { company, staff });
    const cancelled = await run.factory.booking('cancelada', { company, staff });
    // Una cancelada solo es visible para la empresa si llegó a tener un pago aprobado.
    const paymentId = (await run.pool.query<{ id: string }>(
      `insert into public.pago (id_reserva, monto_cobrado, metodo_pago, referencia_transaccion, fecha_transaccion, estado)
       values ($1, 1500, 'tarjeta_credito', $2, now(), 'aprobado') returning id_pago as id`, [cancelled.bookingId, `${cancelled.code}-PAGO`])).rows[0]!.id;
    run.registry.addRow('public.pago', paymentId);
    await run.pool.query('update public.reserva set direccion_latitud = 18.4861, direccion_longitud = -69.9312 where id_reserva = any($1::uuid[])', [[live.bookingId, cancelled.bookingId]]);

    const manager = await auth(company.manager);
    const seen = await request(app).get(api(`/empresa/reservas/${live.bookingId}`)).set(manager);
    expect(seen.body.direccion).toMatchObject({ calle: expect.any(String), ...PIN });
    const hidden = await request(app).get(api(`/empresa/reservas/${cancelled.bookingId}`)).set(manager);
    expect(hidden.body.direccion).toMatchObject({ calle: null, latitud: null, longitud: null });

    const worker = await auth(staff);
    expect((await request(app).get(api(`/personal/asignaciones/${live.bookingId}`)).set(worker)).body.direccion).toMatchObject(PIN);
    expect((await request(app).get(api(`/personal/asignaciones/${cancelled.bookingId}`)).set(worker)).body.direccion).toMatchObject({ calle: null, latitud: null, longitud: null });

    const update = (sql: string) => run.pool.query(sql, [live.bookingId]);
    await expect(update('update public.reserva set direccion_longitud = null where id_reserva = $1')).rejects.toThrow(/ck_reserva_coordenadas/);
    await expect(update('update public.reserva set direccion_latitud = 40, direccion_longitud = -70 where id_reserva = $1')).rejects.toThrow(/ck_reserva_coordenadas/);
  }, 180_000);

  it('PR-108-012 · la geocodificación inversa exige un hogar con sesión, valida el rango, devuelve la dirección sugerida (o todo nulo sin llave de Google) y a la consulta 21 en una hora responde 429 [CO-8]', async () => {
    const household = await run.factory.household();
    const h = await auth(household);
    const url = api('/hogar/geocodificacion/inversa');

    expect((await request(app).get(url).query(PIN)).status).toBe(401);
    expect((await request(app).get(url).query(PIN).set(await auth(await run.factory.admin('soporte')))).status).toBe(403);
    expect((await request(app).get(url).set(h)).status).toBe(400);
    expect((await request(app).get(url).query({ latitud: 40.7, longitud: -74 }).set(h)).status).toBe(400);
    expect((await request(app).get(url).query({ lat: 18.4, lng: -69.9 }).set(h)).status).toBe(400);

    const ok = await request(app).get(url).query(PIN).set(h);
    expect(ok.status).toBe(200);
    expect(Object.keys(ok.body).sort()).toEqual(['calle', 'ciudad', 'sector']);
    if (!run.config.maps) expect(ok.body).toEqual({ calle: null, sector: null, ciudad: null });

    // Ya va 1 consulta válida (las inválidas no cuentan): 19 más llegan a 20 y la siguiente se corta.
    for (let i = 0; i < 19; i++) expect((await request(app).get(url).query(PIN).set(h)).status).toBe(200);
    const limited = await request(app).get(url).query(PIN).set(h);
    expect(limited.status).toBe(429);
    expect(limited.body.error.codigo).toBe('geocoding_rate_limit');
    const other = await run.factory.household();
    expect((await request(app).get(url).query(PIN).set(await auth(other))).status).toBe(200);
  }, 240_000);
});

describe('ETA que manda la app', () => {
  it('PR-108-013 · iniciar-trayecto valida etaMinutos entre 1 y 240; sin él o con un decimal es 400 [CO-8, DC-6]', async () => {
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const booking = await run.factory.booking('confirmada', { company, staff });
    const h = await auth(staff);
    const trip = (body: Record<string, unknown>) => request(app).post(api(`/personal/asignaciones/${booking.bookingId}/iniciar-trayecto`)).set(h).send(body);

    for (const eta of [0, -5, 241, 600, 1.5, '20']) expect((await trip({ etaMinutos: eta })).status).toBe(400);
    expect((await trip({})).status).toBe(400);
    expect((await request(app).post(api(`/personal/asignaciones/${booking.bookingId}/confirmar-recepcion`)).set(h)).status).toBe(200);
    expect((await trip({ etaMinutos: 240 })).status).toBe(200);
  }, 180_000);
});
