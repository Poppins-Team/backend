import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** CO-4 (OC-1): consulta de reservas del administrador contra Supabase real. */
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
  for (const r of (await run.pool.query<{ id: string }>('select id_seguimiento as id from public.seguimiento where id_reserva = any($1::uuid[])', [bookings])).rows) run.registry.addRow('public.seguimiento', r.id);
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const audited = async (adminId: string, entityId: string) => (await run.pool.query<{ accion: string }>(
  'select accion from public.bitacora_auditoria where id_administrador = $1 and id_entidad_afectada = $2', [adminId, entityId])).rows.map((r) => r.accion);

describe('consulta de reservas del administrador contra Supabase', () => {
  it('PR-104-003 · el listado filtra por estado, empresa y código y pagina; un hogar o una empresa reciben 403 [S2, P6, 1.4.5.4]', async () => {
    const company = await run.factory.certifiedCompany();
    const confirmed = await run.factory.booking('confirmada', { company });
    await run.factory.booking('completada', { company });
    const finance = await run.factory.admin('finanzas');
    const h = await bearer(finance);

    const all = await request(app).get(api('/admin/reservas')).query({ idEmpresa: company.companyId }).set(h);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    const onlyConfirmed = await request(app).get(api('/admin/reservas')).query({ idEmpresa: company.companyId, estado: 'confirmada' }).set(h);
    expect(onlyConfirmed.body.elementos.map((b: { idReserva: string }) => b.idReserva)).toEqual([confirmed.bookingId]);
    expect(onlyConfirmed.body.elementos[0]).toMatchObject({ codigo: confirmed.code, idEmpresa: company.companyId, totalCentavos: 150_000 });
    const byCode = await request(app).get(api('/admin/reservas')).query({ codigo: confirmed.code.toLowerCase() }).set(h);
    expect(byCode.body.total).toBe(1);
    const paged = await request(app).get(api('/admin/reservas')).query({ idEmpresa: company.companyId, limite: 1, pagina: 2 }).set(h);
    expect(paged.body).toMatchObject({ pagina: 2, limite: 1, total: 2 });
    expect(paged.body.elementos).toHaveLength(1);
    expect((await request(app).get(api('/admin/reservas')).query({ limite: 51 }).set(h)).status).toBe(400);

    expect((await request(app).get(api('/admin/reservas')).set(await bearer(await run.factory.household()))).status).toBe(403);
    expect((await request(app).get(api('/admin/reservas')).set(await bearer(company.manager))).status).toBe(403);
  }, 180_000);

  it('PR-104-004 · el detalle trae precios, pago, personal e hitos; finanzas no ve la calle y soporte sí; cada consulta queda en la bitácora; sin token de la pasarela [RS-15, RS-18, S13, S15]', async () => {
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const booking = await run.factory.booking('en_camino', { company, staff, priceCents: 200_000 });
    await run.pool.query("insert into public.seguimiento (id_reserva, id_personal, evento_seguimiento, eta_minutos) values ($1, $2, 'en_camino', 20)", [booking.bookingId, staff.profileId]);

    const finance = await run.factory.admin('finanzas');
    const support = await run.factory.admin('soporte');
    const asFinance = await request(app).get(api(`/admin/reservas/${booking.bookingId}`)).set(await bearer(finance));
    expect(asFinance.status).toBe(200);
    expect(asFinance.body).toMatchObject({
      idReserva: booking.bookingId, estado: 'en_camino', codigo: booking.code,
      direccion: { calle: null, ciudad: null, sector: expect.any(String) },
      desglose: { subtotalCentavos: 200_000, totalCentavos: 200_000 },
      pago: { estado: 'aprobado', montoCobradoCentavos: 200_000, metodoPago: 'tarjeta_credito' },
      personal: { idPersonal: staff.profileId },
      hitos: [{ evento: 'en_camino', etaMinutos: 20 }], incidencias: [], tickets: [],
    });
    expect(JSON.stringify(asFinance.body)).not.toMatch(/token|CANARIO/i);

    const asSupport = await request(app).get(api(`/admin/reservas/${booking.bookingId}`)).set(await bearer(support));
    expect(asSupport.body.direccion).toMatchObject({ calle: expect.any(String), ciudad: expect.any(String) });

    expect(await audited(finance.profileId, booking.bookingId)).toEqual(['ver_reserva']);
    expect(await audited(support.profileId, booking.bookingId)).toEqual(['ver_reserva']);
    expect((await request(app).get(api('/admin/reservas/00000000-0000-4000-8000-000000000999')).set(await bearer(finance))).status).toBe(404);
    expect((await request(app).get(api(`/admin/reservas/${booking.bookingId}`)).set(await bearer(company.manager))).status).toBe(403);
  }, 180_000);
});
