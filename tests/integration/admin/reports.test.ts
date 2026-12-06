import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Reportes, catálogo y bitácora de punta a punta (CP6.5, "Completo cuando"). */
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

const api = (path: string) => `/api/v1${path}`;
/** Un código de categoría válido (minúsculas, dígitos y guion bajo) y único por corrida. */
const categoryCode = (suffix: string) => `t_${run.runId}_${suffix}`.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(-40);
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });

describe('reportes, catálogo y bitácora contra Supabase real', () => {
  it('PR-65-005 · el reporte de ingresos cuadra con los pagos de las fábricas en su categoría, y el CSV escapa una categoría con fórmula, comillas, comas y acentos [CP6.5, A4, P6]', async () => {
    const operations = await run.factory.admin('operaciones');
    const h = await bearer(operations);
    const name = `=HIPERVINCULO("x"), señal ${run.runId}`;
    const created = await request(app).post(api('/admin/categorias')).set(h).send({ nombre: name, codigo: categoryCode('formula') });
    expect(created.status).toBe(201);
    run.registry.addRow('public.categoria_servicio', created.body.idCategoria);

    const from = new Date(Date.now() - 60_000);
    const company = await run.factory.certifiedCompany();
    const a = await run.factory.booking('completada', { company, priceCents: 150_000 });
    const b = await run.factory.booking('completada', { company, priceCents: 90_000 });
    for (const x of [a, b]) {
      await run.pool.query('update public.reserva set id_categoria = $2, categoria_nombre = $3 where id_reserva = $1', [x.bookingId, created.body.idCategoria, name]);
    }
    await run.pool.query('update public.pago set comision_poppins = 225.00, monto_neto = 1275.00 where id_pago = $1', [a.paymentId]);
    await run.pool.query('update public.pago set monto_reembolsado = 100.00 where id_pago = $1', [b.paymentId]);
    const to = new Date(Date.now() + 60_000);

    const finance = await run.factory.admin('finanzas');
    const report = await request(app).get(api('/admin/reportes/ingresos')).set(await bearer(finance)).query({ desde: from.toISOString(), hasta: to.toISOString() });
    expect(report.status).toBe(200);
    const row = report.body.porCategoria.find((r: { clave: string }) => r.clave === name);
    expect(row).toEqual({ clave: name, pagos: 2, brutoCentavos: 240_000, reembolsadoCentavos: 10_000, comisionCentavos: 22_500, netoCentavos: 127_500 });

    const csv = await request(app).get(api('/admin/reportes/ingresos')).set(await bearer(finance)).query({ desde: from.toISOString(), hasta: to.toISOString(), formato: 'csv' });
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.text).toContain(`"categoria","'=HIPERVINCULO(""x""), señal ${run.runId}",2,240000,10000,22500,127500`);

    const bookings = await request(app).get(api('/admin/reportes/reservas')).set(await bearer(finance)).query({ desde: from.toISOString(), hasta: to.toISOString() });
    expect(bookings.body.filas.find((r: { clave: string }) => r.clave === 'completada').cantidad).toBeGreaterThanOrEqual(2);
    expect((await request(app).get(api('/admin/reportes/desconocido')).set(await bearer(finance))).status).toBe(404);
  }, 180_000);

  it('PR-65-006 · catálogo: una categoría en uso no se borra (409) y una libre sí; los adicionales igual; soporte no gestiona el catálogo (403); todo en la bitácora [CP6.5, S2, S15]', async () => {
    const operations = await run.factory.admin('operaciones');
    const h = await bearer(operations);
    const booking = await run.factory.booking('confirmada');
    const used = (await run.pool.query<{ id_categoria: string }>('select id_categoria from public.reserva where id_reserva = $1', [booking.bookingId])).rows[0]!.id_categoria;
    const busy = await request(app).delete(api(`/admin/categorias/${used}`)).set(h);
    expect(busy.status).toBe(409);
    expect(busy.body.error.codigo).toBe('in_use');

    const free = await request(app).post(api('/admin/categorias')).set(h).send({ nombre: `[PRUEBA ${run.runId}] Libre`, codigo: categoryCode('libre'), precioReferencialCentavos: 120_000 });
    run.registry.addRow('public.categoria_servicio', free.body.idCategoria);
    expect((await request(app).patch(api(`/admin/categorias/${free.body.idCategoria}`)).set(h).send({ descripcion: 'Editada' })).body.descripcion).toBe('Editada');
    expect((await request(app).delete(api(`/admin/categorias/${free.body.idCategoria}`)).set(h)).status).toBe(204);

    const addon = await run.factory.addon();
    await run.factory.offerAddon(await run.factory.certifiedCompany(), addon, 10_000);
    expect((await request(app).delete(api(`/admin/servicios-adicionales/${addon}`)).set(h)).status).toBe(409);
    const extra = await request(app).post(api('/admin/servicios-adicionales')).set(h).send({ nombre: `[PRUEBA ${run.runId}] Extra` });
    run.registry.addRow('public.servicio_adicional', extra.body.idServicioAdicional);
    expect((await request(app).delete(api(`/admin/servicios-adicionales/${extra.body.idServicioAdicional}`)).set(h)).status).toBe(204);

    const support = await run.factory.admin('soporte');
    expect((await request(app).post(api('/admin/categorias')).set(await bearer(support)).send({ nombre: 'No', codigo: 'no_permitida' })).status).toBe(403);
    const actions = (await run.pool.query<{ accion: string }>(
      'select accion from public.bitacora_auditoria where id_administrador = $1 order by fecha_creacion', [operations.profileId])).rows.map((r) => r.accion);
    expect(actions).toEqual(['crear_categoria', 'editar_categoria', 'eliminar_categoria', 'crear_servicio_adicional', 'eliminar_servicio_adicional']);
  }, 180_000);

  it('PR-65-007 · la bitácora la consulta solo el superadmin, filtrada por administrador y acción [RS-21, S2, S15]', async () => {
    const operations = await run.factory.admin('operaciones');
    const h = await bearer(operations);
    const created = await request(app).post(api('/admin/servicios-adicionales')).set(h).send({ nombre: `[PRUEBA ${run.runId}] Bitácora` });
    run.registry.addRow('public.servicio_adicional', created.body.idServicioAdicional);

    expect((await request(app).get(api('/admin/bitacora')).set(h)).status).toBe(403);
    const superadmin = await run.factory.admin('superadmin');
    const log = await request(app).get(api('/admin/bitacora')).set(await bearer(superadmin))
      .query({ idAdministrador: operations.profileId, accion: 'crear_servicio_adicional' });
    expect(log.status).toBe(200);
    expect(log.body.total).toBe(1);
    expect(log.body.elementos[0]).toMatchObject({
      idAdministrador: operations.profileId, accion: 'crear_servicio_adicional', entidad: 'servicio_adicional', idEntidad: created.body.idServicioAdicional,
    });
  }, 180_000);
});
