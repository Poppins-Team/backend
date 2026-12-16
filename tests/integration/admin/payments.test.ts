import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { BUSINESS_TIME_ZONE } from '../../../src/shared/time-zone.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAdmin, TestBooking } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Pagos para la administración de punta a punta (CP6.3, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  const bookings = run.registry.rows('public.reserva');
  for (const r of (await run.pool.query<{ id: string }>('select id from interno.outbox where id_agregado = any($1::uuid[])', [bookings])).rows) run.registry.addRow('interno.outbox', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAdmin) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const reference = (b: TestBooking) => `${b.code}-PAGO`;
const payment = async (b: TestBooking) => (await run.pool.query<{ estado: string; monto_reembolsado: string; estado_liquidacion: string; fecha_liquidacion: Date | null }>(
  'select estado, monto_reembolsado, estado_liquidacion, fecha_liquidacion from public.pago where id_pago = $1', [b.paymentId])).rows[0]!;
const auditActions = async (adminId: string, entityId: string) => (await run.pool.query<{ accion: string }>(
  'select accion from public.bitacora_auditoria where id_administrador = $1 and id_entidad_afectada = $2 order by fecha_creacion', [adminId, entityId])).rows.map((r) => r.accion);

/** La pasarela simulada conoce el cobro de la fábrica (misma referencia) por `amountCents`, aprobado. */
async function knownToGateway(b: TestBooking, amountCents = b.priceCents): Promise<void> {
  await container.adapters.gateway.createSession({ reference: reference(b), amount: amountCents, currency: 'DOP', description: 'Prueba' });
  container.adapters.gateway.resolve(reference(b), 'aprobado');
}

describe('pagos para la administración contra Supabase real', () => {
  it('PR-63-006 · reembolso parcial contra la pasarela: se acumula con bitácora y evento; uno que excede lo cobrado → 409 y nada cambia; operaciones consulta pero no reembolsa [RN-17, S14, S15, S2]', async () => {
    const booking = await run.factory.booking('completada', { priceCents: 120_000 });
    await knownToGateway(booking);
    const finance = await run.factory.admin('finanzas');
    const h = await bearer(finance);
    const operations = await bearer(await run.factory.admin('operaciones'));

    const seen = await request(app).get(api(`/admin/pagos/${booking.paymentId}`)).set(operations);
    expect(seen.status).toBe(200);
    expect(JSON.stringify(seen.body)).not.toMatch(/token/i);
    expect((await request(app).post(api(`/admin/pagos/${booking.paymentId}/reembolsar`)).set(operations).send({ montoCentavos: 1_000, motivo: 'No puedo' })).status).toBe(403);

    const partial = await request(app).post(api(`/admin/pagos/${booking.paymentId}/reembolsar`)).set(h).send({ montoCentavos: 40_000, motivo: 'Faltó un cuarto' });
    expect(partial.status).toBe(200);
    expect(partial.body).toMatchObject({ estado: 'aprobado', reembolsadoCentavos: 40_000 });
    const excess = await request(app).post(api(`/admin/pagos/${booking.paymentId}/reembolsar`)).set(h).send({ montoCentavos: 80_001, motivo: 'Demasiado' });
    expect(excess.status).toBe(409);
    expect(excess.body.error.codigo).toBe('refund_exceeds_charge');
    expect(await payment(booking)).toMatchObject({ estado: 'aprobado', monto_reembolsado: '400.00' });
    expect(await auditActions(finance.profileId, booking.paymentId!)).toEqual(['reembolsar_pago']);
    const events = (await run.pool.query<{ tipo_evento: string }>("select tipo_evento from interno.outbox where id_agregado = $1", [booking.bookingId])).rows;
    expect(events.map((e) => e.tipo_evento)).toEqual(['reembolso_procesado']);
  }, 180_000);

  it('PR-63-009 · el reembolso deja la comisión y el neto recalculados sobre lo retenido con la tasa de la empresa; un pago ya liquidado → 409 [§7.4, CP6.3, S14]', async () => {
    const company = await run.factory.certifiedCompany();
    await run.pool.query('update public.empresa set tasa_comision = 10.00 where id_empresa = $1', [company.companyId]);
    const booking = await run.factory.booking('completada', { company, priceCents: 200_000 });
    await knownToGateway(booking);
    const h = await bearer(await run.factory.admin('finanzas'));

    // RD$2.000 al 10 %: reembolsar RD$500 deja 1.500 retenidos → comisión 150 y neto 1.350.
    expect((await request(app).post(api(`/admin/pagos/${booking.paymentId}/reembolsar`)).set(h).send({ montoCentavos: 50_000, motivo: 'Faltó un cuarto' })).status).toBe(200);
    const saved = (await run.pool.query<{ monto_reembolsado: string; comision_poppins: string; monto_neto: string }>(
      'select monto_reembolsado, comision_poppins, monto_neto from public.pago where id_pago = $1', [booking.paymentId])).rows[0]!;
    expect(saved).toEqual({ monto_reembolsado: '500.00', comision_poppins: '150.00', monto_neto: '1350.00' });

    const settled = await run.factory.booking('completada', { company });
    await knownToGateway(settled);
    await run.pool.query("update public.pago set estado_liquidacion = 'liquidada', fecha_liquidacion = now() where id_pago = $1", [settled.paymentId]);
    const refused = await request(app).post(api(`/admin/pagos/${settled.paymentId}/reembolsar`)).set(h).send({ montoCentavos: 1_000, motivo: 'Ya liquidado' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.codigo).toBe('payment_settled');
    expect((await payment(settled)).monto_reembolsado).toBe('0.00');
  }, 180_000);

  it('PR-63-007 · la conciliación del día detecta las diferencias plantadas (monto distinto y referencia desconocida) y no marca el pago que cuadra [CP6.3, S14, S15]', async () => {
    const ok = await run.factory.booking('confirmada', { priceCents: 90_000 });
    const wrongAmount = await run.factory.booking('confirmada', { priceCents: 90_000 });
    const unknown = await run.factory.booking('confirmada', { priceCents: 90_000 });
    await knownToGateway(ok);
    await knownToGateway(wrongAmount, 85_000);
    const finance = await run.factory.admin('finanzas');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE }).format(new Date());

    const res = await request(app).get(api('/admin/pagos/conciliacion')).set(await bearer(finance)).query({ fecha: today });
    expect(res.status).toBe(200);
    const mine = new Map((res.body.diferencias as { idPago: string; tipo: string }[]).map((d) => [d.idPago, d.tipo]));
    expect(mine.get(wrongAmount.paymentId!)).toBe('monto_distinto');
    expect(mine.get(unknown.paymentId!)).toBe('desconocido_en_pasarela');
    expect(mine.has(ok.paymentId!)).toBe(false);
    const audits = (await run.pool.query<{ n: number }>(
      "select count(*)::int as n from public.bitacora_auditoria where id_administrador = $1 and accion = 'conciliar_pagos'", [finance.profileId])).rows[0]!.n;
    expect(audits).toBe(1);
  }, 180_000);

  it('PR-63-008 · liquidar: un pago de reserva no completada → 409 y ninguno se liquida; los completados quedan liquidados con fecha; la comisión de la empresa se fija con bitácora [CP6.3, D-26, S15]', async () => {
    const company = await run.factory.certifiedCompany();
    const done = await run.factory.booking('completada', { company });
    const open = await run.factory.booking('confirmada', { company });
    const finance = await run.factory.admin('finanzas');
    const h = await bearer(finance);

    const refused = await request(app).post(api('/admin/liquidaciones')).set(h).send({ idsPago: [done.paymentId, open.paymentId] });
    expect(refused.status).toBe(409);
    expect(refused.body.error.detalles).toEqual({ idsPago: [open.paymentId] });
    expect((await payment(done)).estado_liquidacion).toBe('por_liquidar');

    const settled = await request(app).post(api('/admin/liquidaciones')).set(h).send({ idsPago: [done.paymentId] });
    // BACKEND-3 G8: el detalle trae los ajustes de la empresa (ninguno aquí) y lo que se le paga.
    expect(settled.body).toMatchObject({ liquidados: 1, ajustes: [], empresas: [{ idEmpresa: done.companyId, pagos: 1, cargosCentavos: 0, abonosCentavos: 0 }] });
    const saved = await payment(done);
    expect(saved.estado_liquidacion).toBe('liquidada');
    expect(saved.fecha_liquidacion).not.toBeNull();
    expect(await auditActions(finance.profileId, done.paymentId!)).toEqual(['liquidar_pago']);

    const rate = await request(app).patch(api(`/admin/empresas/${company.companyId}/comision`)).set(h).send({ tasaComision: 12.5 });
    expect(rate.body).toEqual({ idEmpresa: company.companyId, tasaComision: 12.5 });
    expect((await run.pool.query<{ tasa_comision: string }>('select tasa_comision from public.empresa where id_empresa = $1', [company.companyId])).rows[0]!.tasa_comision).toBe('12.50');
    expect(await auditActions(finance.profileId, company.companyId)).toEqual(['cambiar_comision']);
  }, 180_000);

  it('PR-123-032 · list con filtro idEmpresa devuelve resumen con totales del conjunto filtrado (solo aprobado y reembolsado suman); el resumen no cambia con la página [BE-015]', async () => {
    const companyA = await run.factory.certifiedCompany();
    const companyB = await run.factory.certifiedCompany();
    // Pagos aprobados de A
    const a1 = await run.factory.booking('completada', { company: companyA, priceCents: 100_000 });
    const a2 = await run.factory.booking('completada', { company: companyA, priceCents: 200_000 });
    await knownToGateway(a1);
    await knownToGateway(a2);
    // Pago reembolsado de A
    const a3 = await run.factory.booking('completada', { company: companyA, priceCents: 50_000 });
    await knownToGateway(a3);
    await run.pool.query("update public.pago set estado = 'reembolsado', monto_reembolsado = monto_cobrado where id_pago = $1", [a3.paymentId]);
    // Comisión y neto conocidos (en pesos, como se guardan): los tres que suman.
    for (const [booking, commission, net] of [[a1, 150, 850], [a2, 300, 1700], [a3, 75, 425]] as const) {
      await run.pool.query('update public.pago set comision_poppins = $2, monto_neto = $3 where id_pago = $1', [booking.paymentId, commission, net]);
    }
    // Pago rechazado de A (no debe sumar)
    const a4 = await run.factory.booking('completada', { company: companyA, priceCents: 75_000 });
    await knownToGateway(a4);
    await run.pool.query("update public.pago set estado = 'rechazado' where id_pago = $1", [a4.paymentId]);
    // Pago de B (no debe aparecer con filtro idEmpresa=A)
    const b1 = await run.factory.booking('completada', { company: companyB, priceCents: 300_000 });
    await knownToGateway(b1);

    const finance = await run.factory.admin('finanzas');
    const h = await bearer(finance);

    // Primera página (limite=1)
    const page1 = await request(app).get(api('/admin/pagos')).set(h).query({ idEmpresa: companyA.companyId, limite: 1, pagina: 1 });
    expect(page1.status).toBe(200);
    expect(page1.body.resumen).toEqual({
      brutoCentavos: 350_000, // 100k + 200k + 50k (aprobados y reembolsado)
      comisionCentavos: 52_500, // 15k + 30k + 7.5k
      netoCentavos: 297_500, // 85k + 170k + 42.5k
      reembolsadoCentavos: 50_000,
      cantidad: 3,
    });
    expect(page1.body.elementos.length).toBe(1);
    expect(page1.body.total).toBe(4); // incluye el rechazado en la lista paginada

    // Segunda página (el resumen debe ser igual)
    const page2 = await request(app).get(api('/admin/pagos')).set(h).query({ idEmpresa: companyA.companyId, limite: 1, pagina: 2 });
    expect(page2.status).toBe(200);
    expect(page2.body.resumen).toEqual(page1.body.resumen);
  }, 180_000);

  it('PR-123-033 · sin filtros, resumen coincide con GET /admin/reportes/ingresos para el mismo rango [BE-015]', async () => {
    const company = await run.factory.certifiedCompany();
    const b1 = await run.factory.booking('completada', { company, priceCents: 100_000 });
    const b2 = await run.factory.booking('completada', { company, priceCents: 200_000 });
    await knownToGateway(b1);
    await knownToGateway(b2);

    const finance = await run.factory.admin('finanzas');
    const h = await bearer(finance);

    const from = new Date(Date.now() - 60_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();

    // La base se comparte con otras pruebas en paralelo: se repite la lectura hasta que ambas vean el mismo conjunto de pagos.
    let pagosRes = await request(app).get(api('/admin/pagos')).set(h).query({ desde: from, hasta: to });
    let reportRes = await request(app).get(api('/admin/reportes/ingresos')).set(h).query({ desde: from, hasta: to });
    for (let attempt = 0; attempt < 5 && pagosRes.body.resumen?.cantidad !== reportRes.body.totales?.pagos; attempt += 1) {
      pagosRes = await request(app).get(api('/admin/pagos')).set(h).query({ desde: from, hasta: to });
      reportRes = await request(app).get(api('/admin/reportes/ingresos')).set(h).query({ desde: from, hasta: to });
    }
    expect(pagosRes.status).toBe(200);
    expect(reportRes.status).toBe(200);
    expect(pagosRes.body.resumen.cantidad).toBeGreaterThanOrEqual(2);

    // El resumen de pagos debe coincidir con los totales del reporte de ingresos
    expect(pagosRes.body.resumen.brutoCentavos).toBe(reportRes.body.totales.brutoCentavos);
    expect(pagosRes.body.resumen.comisionCentavos).toBe(reportRes.body.totales.comisionCentavos);
    expect(pagosRes.body.resumen.netoCentavos).toBe(reportRes.body.totales.netoCentavos);
    expect(pagosRes.body.resumen.reembolsadoCentavos).toBe(reportRes.body.totales.reembolsadoCentavos);
    expect(pagosRes.body.resumen.cantidad).toBe(reportRes.body.totales.pagos);
  }, 180_000);

  it('PR-123-034 · filtro estado=rechazado devuelve resumen en ceros (esos estados no suman por el criterio) [BE-015]', async () => {
    const company = await run.factory.certifiedCompany();
    const b1 = await run.factory.booking('completada', { company, priceCents: 100_000 });
    await knownToGateway(b1);
    await run.pool.query("update public.pago set estado = 'rechazado' where id_pago = $1", [b1.paymentId]);

    const finance = await run.factory.admin('finanzas');
    const h = await bearer(finance);

    const res = await request(app).get(api('/admin/pagos')).set(h).query({ estado: 'rechazado', idEmpresa: company.companyId });
    expect(res.status).toBe(200);
    expect(res.body.resumen).toEqual({
      brutoCentavos: 0,
      comisionCentavos: 0,
      netoCentavos: 0,
      reembolsadoCentavos: 0,
      cantidad: 0,
    });
    // La lista sí muestra el pago rechazado
    expect(res.body.elementos.length).toBe(1);
    expect(res.body.elementos[0].estado).toBe('rechazado');
  }, 180_000);
});
