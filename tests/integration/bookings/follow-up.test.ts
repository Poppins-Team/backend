import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestBooking, TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Seguimiento y cancelación del hogar de punta a punta (CP3.5, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // La cancelación y las pruebas crean filas que la fábrica no conoce: se registran antes de limpiar.
  const ids = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [ids])).rows) run.registry.addRow('interno.outbox', r.id);
  for (const r of (await run.pool.query<{ id: string }>('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', [ids])).rows) run.registry.addRow('public.seguimiento', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const tokenOf = async (h: TestHousehold) => (await run.factory.session(h)).accessToken;
const auth = async (h: TestHousehold) => ({ Authorization: `Bearer ${await tokenOf(h)}` });

const preview = async (h: TestHousehold, b: TestBooking) => request(app).get(`/api/v1/hogar/reservas/${b.bookingId}/cancelacion`).set(await auth(h));
const cancel = async (h: TestHousehold, b: TestBooking, accepted: number, reason = 'Cambio de planes') =>
  request(app).post(`/api/v1/hogar/reservas/${b.bookingId}/cancelar`).set(await auth(h)).send({ motivo: reason, montoRetenidoAceptadoCentavos: accepted });

const bookingRow = async (b: TestBooking) => (await run.pool.query<{ estado_reserva: string; motivo_cancelacion: string | null }>(
  'select estado_reserva, motivo_cancelacion from public.reserva where id_reserva = $1', [b.bookingId])).rows[0]!;
const occupied = async (b: TestBooking) => (await run.pool.query<{ cupos_ocupados: number }>(
  'select cupos_ocupados from public.cupo where id_cupo = $1', [b.slotId])).rows[0]!.cupos_ocupados;
const payment = async (b: TestBooking) => (await run.pool.query<{ estado: string; monto_cobrado: string; monto_reembolsado: string; comision_poppins: string; monto_neto: string }>(
  'select estado, monto_cobrado, monto_reembolsado, comision_poppins, monto_neto from public.pago where id_reserva = $1', [b.bookingId])).rows[0];
const refundEvents = async (b: TestBooking) => (await run.pool.query<{ payload: { montoCentavos: number } }>(
  "select payload from interno.outbox where id_agregado = $1 and tipo_evento = 'reembolso_requerido'", [b.bookingId])).rows;
const cents = (numeric: string) => Math.round(Number(numeric) * 100);

/** Un hogar con una reserva en el estado pedido (la fábrica respeta RN-04 y RN-05 y ocupa el cupo). */
async function bookingIn(state: TestBooking['state']) {
  const household = await run.factory.household();
  const booking = await run.factory.booking(state, { household });
  return { household, booking };
}

describe('cancelar y seguir una reserva contra Supabase real', () => {
  it('PR-35-030 · cancelar confirmada retiene el 15 %, reembolsa el resto, recalcula comisión y neto sobre lo retenido, libera el cupo y encola reembolso_requerido [D-28, §7.4, S14]', async () => {
    const { household, booking } = await bookingIn('confirmada');
    const retained = Math.floor(booking.priceCents * 0.15);
    const view = await preview(household, booking);
    expect(view.status).toBe(200);
    expect(view.body).toEqual({
      estado: 'confirmada', permitida: true, porcentaje: 15, montoCobradoCentavos: booking.priceCents,
      montoRetenidoCentavos: retained, montoReembolsoCentavos: booking.priceCents - retained,
    });
    expect(await occupied(booking)).toBe(1);

    const res = await cancel(household, booking, retained);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'cancelada', montoRetenidoCentavos: retained, montoReembolsoCentavos: booking.priceCents - retained });
    expect(await bookingRow(booking)).toEqual({ estado_reserva: 'cancelada', motivo_cancelacion: 'Cambio de planes' });
    expect(await occupied(booking)).toBe(0);

    const p = (await payment(booking))!;
    expect(p.estado).toBe('aprobado'); // RN-17: el pago no se borra ni se anula
    expect(cents(p.monto_reembolsado)).toBe(booking.priceCents - retained);
    expect(cents(p.comision_poppins) + cents(p.monto_neto)).toBe(retained);
    expect(cents(p.comision_poppins)).toBeGreaterThan(0);
    expect(await refundEvents(booking)).toEqual([{ payload: { montoCentavos: booking.priceCents - retained } }]);
  }, 120_000);

  it('PR-35-031 · cancelar en_camino retiene el 30 % [D-28]', async () => {
    const { household, booking } = await bookingIn('en_camino');
    const retained = Math.floor(booking.priceCents * 0.30);
    expect((await preview(household, booking)).body).toMatchObject({ estado: 'en_camino', porcentaje: 30, montoRetenidoCentavos: retained });
    const res = await cancel(household, booking, retained);
    expect(res.status).toBe(200);
    expect(cents((await payment(booking))!.monto_reembolsado)).toBe(booking.priceCents - retained);
  }, 120_000);

  it('PR-35-032 · cancelar agendada no genera reembolso: no hubo cobro [§7.1]', async () => {
    const { household, booking } = await bookingIn('agendada');
    expect((await preview(household, booking)).body).toMatchObject({ estado: 'agendada', permitida: true, montoRetenidoCentavos: 0, montoReembolsoCentavos: 0 });
    expect((await cancel(household, booking, 0)).status).toBe(200);
    expect((await bookingRow(booking)).estado_reserva).toBe('cancelada');
    expect(await payment(booking)).toBeUndefined();
    expect(await refundEvents(booking)).toEqual([]);
    expect(await occupied(booking)).toBe(0);
  }, 120_000);

  it('PR-35-033 · un monto retenido aceptado desactualizado → 409 penalidad_cambio con la vista previa nueva, y nada cambia [D-28, S9]', async () => {
    const { household, booking } = await bookingIn('en_camino');
    const res = await cancel(household, booking, Math.floor(booking.priceCents * 0.15)); // aceptó el 15 %, ya va en camino
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('penalty_changed');
    expect(res.body.error.detalles.vistaPrevia).toMatchObject({ estado: 'en_camino', porcentaje: 30, montoRetenidoCentavos: Math.floor(booking.priceCents * 0.30) });
    expect((await bookingRow(booking)).estado_reserva).toBe('en_camino');
    expect(await occupied(booking)).toBe(1);
    expect(cents((await payment(booking))!.monto_reembolsado)).toBe(0);
  }, 120_000);

  it('PR-35-034 · en_ejecucion no se cancela (409 que apunta al ticket); cancelar dos veces la misma reserva → la 2.ª 409 y el cupo bajó una sola vez [§7.1, RF-13, S9]', async () => {
    const running = await bookingIn('en_ejecucion');
    expect((await preview(running.household, running.booking)).body).toMatchObject({ permitida: false, estado: 'en_ejecucion' });
    const refused = await cancel(running.household, running.booking, 0);
    expect(refused.status).toBe(409);
    expect(refused.body.error.codigo).toBe('cancellation_not_allowed');
    expect(refused.body.error.mensaje).toMatch(/ticket/i);

    const { household, booking } = await bookingIn('agendada');
    const [a, b] = await Promise.all([cancel(household, booking, 0), cancel(household, booking, 0)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await occupied(booking)).toBe(0);
    expect((await cancel(household, booking, 0)).body.error.codigo).toBe('booking_cancelled');
  }, 120_000);

  it('PR-35-035 · la reserva de otro hogar no se ve ni se cancela: seguimiento, vista previa y cancelar dan 404 [RS-07, S3]', async () => {
    const { booking } = await bookingIn('confirmada');
    const intruder = await run.factory.household();
    const headers = await auth(intruder);
    expect((await request(app).get(`/api/v1/hogar/reservas/${booking.bookingId}/seguimiento`).set(headers)).status).toBe(404);
    expect((await preview(intruder, booking)).status).toBe(404);
    expect((await cancel(intruder, booking, 0)).status).toBe(404);
    expect((await bookingRow(booking)).estado_reserva).toBe('confirmada');
  }, 120_000);

  it('PR-35-036 · seguimiento de una reserva en_camino: hitos en orden con ETA, nombre del personal y teléfono de la empresa, sin el documento del personal [RF-06, RS-15]', async () => {
    const { household, booking } = await bookingIn('en_camino');
    await run.pool.query(
      `insert into public.seguimiento (id_reserva, id_personal, evento_seguimiento, eta_minutos, fecha_evento)
       values ($1, $2, 'asignado', null, now() - interval '10 minutes'), ($1, $2, 'en_camino', 15, now())`,
      [booking.bookingId, booking.staffProfileId]);
    // Cifrado como lo guardaría la API (RS-15): así el escaneo global de S10 (PR-81-011) no ve texto claro.
    const storedDocument = new FieldCipher(run.config.encryptionKey).encrypt('DOCUMENTO-SECRETO-001', 'personal.documento_identidad');
    await run.pool.query('update public.personal set documento_identidad = $2 where id_personal = $1', [booking.staffProfileId, storedDocument]);
    const staff = (await run.pool.query<{ nombres: string; apellidos: string }>('select nombres, apellidos from public.personal where id_personal = $1', [booking.staffProfileId])).rows[0]!;
    const company = (await run.pool.query<{ nombre_comercial: string; telefono_contacto: string }>(
      'select nombre_comercial, telefono_contacto from public.empresa where id_empresa = $1', [booking.companyId])).rows[0]!;

    const res = await request(app).get(`/api/v1/hogar/reservas/${booking.bookingId}/seguimiento`).set(await auth(household));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      idReserva: booking.bookingId, estado: 'en_camino',
      hitos: [{ evento: 'asignado', etaMinutos: null }, { evento: 'en_camino', etaMinutos: 15 }],
      personal: { nombres: staff.nombres, apellidos: staff.apellidos },
      empresa: { nombreComercial: company.nombre_comercial, telefono: company.telefono_contacto },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/documento|DOCUMENTO-SECRETO/i);
    expect(JSON.stringify(res.body)).not.toContain(storedDocument);
  }, 120_000);
});
