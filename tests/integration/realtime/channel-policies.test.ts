import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { EVIDENCE_PATH_CONTEXT } from '../../../src/infrastructure/repositories/bookings/staff-bookings.pg.js';
import type { Logger } from '../../../src/shared/log.js';
import { pngImage } from '../../support/files.js';
import type { TestAccount, TestBooking } from '../../support/factories.js';
import { RealtimeActor, waitFor, type RealtimeConfig } from '../../support/realtime.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * Batería de políticas del canal `reserva:<id>` (CP7.3, S19) con M-003 aplicada: clientes supabase-js reales,
 * autenticados como cada actor, contra el proyecto real.
 */
let run: TestRunContext;
let container: Container;
let rt: RealtimeConfig;
const actors: RealtimeActor[] = [];

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  rt = { supabaseUrl: run.config.supabase.url, anonKey: run.config.supabase.anonKey };
}, 60_000);

const cipher = () => new FieldCipher(run.config.encryptionKey);

afterAll(async () => {
  for (const a of actors) await a.close();
  // Lo que crearon las acciones en campo de PR-73-006: hitos, evidencias y eventos.
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', [bookings])).rows) run.registry.addRow('public.seguimiento', r.id);
  for (const r of (await run.pool.query<{ id: string }>('select id_evidencia as id from public.evidencia_reserva where id_reserva = any($1::uuid[])', [bookings])).rows) run.registry.addRow('public.evidencia_reserva', r.id);
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

async function as(account: TestAccount | null): Promise<RealtimeActor> {
  const a = new RealtimeActor(rt, account ? (await run.factory.session(account)).accessToken : null);
  actors.push(a);
  return a;
}

const topic = (b: TestBooking) => `reserva:${b.bookingId}`;

/** Una reserva con sus partes: hogar dueño, responsable de la empresa y personal asignado; y dos ajenos. */
async function scenario(state: 'confirmada' | 'en_camino' | 'completada') {
  const household = await run.factory.household();
  const company = await run.factory.certifiedCompany();
  const staff = await run.factory.verifiedStaff(company);
  const booking = await run.factory.booking(state, { household, company, staff });
  return { household, company, staff, booking };
}

describe('políticas del canal de la reserva (M-003) contra Supabase real', () => {
  it('PR-73-001 · el proyecto solo admite canales privados: un canal público del mismo tema no acepta suscripciones [RS-19, S19, CP7.3]', async () => {
    const { household, booking } = await scenario('en_camino');
    const joined = await (await as(household)).join(topic(booking), { private: false });
    // Si esto falla: Realtime > Settings > desactivar "Allow public access" (solo canales privados). Ver PENDING.
    expect(joined.status, `canal público aceptado: activar "solo canales privados" en el panel (${joined.error ?? ''})`).not.toBe('SUBSCRIBED');
  }, 120_000);

  it('PR-73-002 · el hogar dueño, el responsable y el personal asignado se unen y reciben el estado que publica el worker; un usuario ajeno no se une [RF-10, RS-19, S19, S13]', async () => {
    const { household, company, staff, booking } = await scenario('en_camino');
    const parties = await Promise.all([as(household), as(company.manager), as(staff)].map(async (p) => (await p).join(topic(booking))));
    for (const p of parties) expect(p.status, p.error ?? '').toBe('SUBSCRIBED');
    const stranger = await (await as(await run.factory.household())).join(topic(booking));
    expect(stranger.status).not.toBe('SUBSCRIBED');
    const anonymous = await (await as(null)).join(topic(booking));
    expect(anonymous.status).not.toBe('SUBSCRIBED');

    await container.adapters.publisher.publish(booking.bookingId, {
      event: 'estado', payload: { estado_reserva: 'en_camino', evento_seguimiento: 'en_camino', eta_minutos: 12, fecha: new Date().toISOString() },
    });
    for (const p of parties) {
      expect(await waitFor(() => p.received.some((m) => m.event === 'estado'))).toBe(true);
      expect(p.received.find((m) => m.event === 'estado')!.payload).toMatchObject({ estado_reserva: 'en_camino', eta_minutos: 12 });
    }
    expect(stranger.received).toEqual([]);
  }, 120_000);

  it('PR-73-003 · solo el personal asignado publica la posición y solo en camino o en ejecución; otro personal no se une; en confirmada su posición no llega [RF-10, RN-13, RS-19, S19]', async () => {
    const { household, company, staff, booking } = await scenario('en_camino');
    const listener = await (await as(household)).join(topic(booking));
    expect(listener.status).toBe('SUBSCRIBED');
    const assigned = await (await as(staff)).join(topic(booking));
    expect(assigned.status).toBe('SUBSCRIBED');
    // Con M-003 sola esto da 'error': Realtime decide la escritura sin el nombre del evento (ver M-005).
    const sent = await assigned.channel.send({ type: 'broadcast', event: 'posicion', payload: { lat: 18.4719, lng: -69.8923 } });
    expect(sent, 'el personal asignado no pudo publicar: falta aplicar M-005').toBe('ok');
    expect(await waitFor(() => listener.received.some((m) => m.event === 'posicion'))).toBe(true);

    const colleague = await (await as(await run.factory.verifiedStaff(company))).join(topic(booking));
    expect(colleague.status).not.toBe('SUBSCRIBED');

    // En confirmada el personal asignado recibe, pero su posición no se publica (todavía no sale).
    const before = await scenario('confirmada');
    const owner = await (await as(before.household)).join(topic(before.booking));
    const early = await (await as(before.staff)).join(topic(before.booking));
    expect(owner.status).toBe('SUBSCRIBED');
    expect(early.status).toBe('SUBSCRIBED');
    await early.channel.send({ type: 'broadcast', event: 'posicion', payload: { lat: 18.4, lng: -69.9 } });
    expect(await waitFor(() => owner.received.some((m) => m.event === 'posicion'), 3_000)).toBe(false);
  }, 180_000);

  it('PR-73-006 · tras un servicio completo con la posición viajando por el canal, no hay ningún registro de posición en PostgreSQL ni en los logs de la API [RN-13, RS-18, S13]', async () => {
    const lines: string[] = [];
    const write = (d: unknown, m?: string) => { lines.push(JSON.stringify([d, m])); };
    const capture: Logger = { debug: write, info: write, warn: write, error: write, child: () => capture };
    const app = createApp({ cases: container.cases, http: container.http, logger: capture });
    const { household, staff, booking } = await scenario('confirmada');
    const h = { Authorization: `Bearer ${(await run.factory.session(staff)).accessToken}` };
    const path = (what: string) => `/api/v1/personal/asignaciones/${booking.bookingId}/${what}`;
    const coords = { lat: 18.4719, lng: -69.8923 };

    const confirmed = await request(app).post(path('confirmar-recepcion')).set(h);
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    // Mandar coordenadas a la API es 400 (RN-13); la posición viaja solo por el canal.
    expect((await request(app).post(path('iniciar-trayecto')).set(h).send({ etaMinutos: 10, ...coords })).status).toBe(400);
    expect((await request(app).post(path('iniciar-trayecto')).set(h).send({ etaMinutos: 10 })).status).toBe(200);
    const listener = await (await as(household)).join(topic(booking));
    const sender = await (await as(staff)).join(topic(booking));
    expect(listener.status).toBe('SUBSCRIBED');
    await sender.channel.send({ type: 'broadcast', event: 'posicion', payload: coords });
    expect((await request(app).post(path('registrar-llegada')).set(h).send({ posicion: coords })).status).toBe(400);
    expect((await request(app).post(path('registrar-llegada')).set(h)).status).toBe(200);
    expect((await request(app).post(path('iniciar-limpieza')).set(h)).status).toBe(200);
    const done = await request(app).post(path('completar')).set(h).attach('fotos', await pngImage(), 'foto.png');
    expect(done.status).toBe(200);
    for (const r of (await run.pool.query<{ archivo_url: string }>('select archivo_url from public.evidencia_reserva where id_reserva = $1', [booking.bookingId])).rows) {
      run.registry.addFile('evidencias', cipher().decrypt(r.archivo_url, EVIDENCE_PATH_CONTEXT));
    }

    // PostgreSQL: ninguna columna de ubicación del personal existe (las coordenadas de la dirección del hogar, M-008/DC-7, son otra
    // cosa: no están ligadas al personal) y la reserva, sus hitos y sus evidencias no guardan coordenadas.
    const columns = (await run.pool.query<{ n: number }>(
      `select count(*)::int as n from information_schema.columns
        where table_schema in ('public', 'interno') and column_name ~* '^(lat|lng|latitud|longitud|ubicacion|posicion)$'
          and not (table_name = 'direccion' and column_name in ('latitud', 'longitud'))`)).rows[0]!.n;
    expect(columns).toBe(0);
    const stored = (await run.pool.query<{ t: string }>(
      `select coalesce((select row_to_json(r)::text from public.reserva r where r.id_reserva = $1), '')
           || coalesce((select json_agg(s)::text from public.seguimiento s where s.id_reserva = $1), '')
           || coalesce((select json_agg(o)::text from interno.outbox o where o.id_agregado = $1), '') as t`, [booking.bookingId])).rows[0]!.t;
    expect(stored).not.toMatch(/18\.47|69\.89/);
    // Logs de la API: ni las coordenadas rechazadas ni ninguna otra aparecen.
    expect(lines.join('\n')).not.toMatch(/18\.47|69\.89/);
  }, 180_000);

  it('PR-73-004 · una reserva cerrada (completada) no admite nuevas suscripciones, ni del hogar dueño [RS-19, S19]', async () => {
    const { household, staff, booking } = await scenario('completada');
    expect((await (await as(household)).join(topic(booking))).status).not.toBe('SUBSCRIBED');
    expect((await (await as(staff)).join(topic(booking))).status).not.toBe('SUBSCRIBED');
  }, 120_000);
});
