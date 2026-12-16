import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import { AuditLogPg } from '../../../src/infrastructure/repositories/audit/audit-log.pg.js';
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

  it('PR-124-012 · la bitácora trae la etiqueta legible de cada entidad (empresa, reserva, ticket, hogar, sector, categoría); lo demás es null; una página mezclada la resuelve completa [BE-016]', async () => {
    const superadmin = await run.factory.admin('superadmin');
    const author = await run.factory.admin('operaciones');
    const audit = new AuditLogPg(run.pool);
    const record = (entity: string, entityId: string | null, extra: { previousValue?: string; newValue?: string } = {}) =>
      audit.insert({ adminId: author.profileId, action: 'prueba_be016', entity, entityId: entityId ?? undefined, reason: 'Prueba BE-016', ...extra });

    const household = await run.factory.household();
    const company = await run.factory.certifiedCompany();
    const booking = await run.factory.booking('confirmada', { company, household });
    const ticket = await request(app).post(api('/hogar/tickets')).set(await bearer(household)).send({ tipo: 'calidad', descripcion: 'Ticket para la bitácora' });
    expect(ticket.status).toBe(201);
    run.registry.addRow('public.ticket_soporte', ticket.body.idTicket);
    const categoryId = await run.factory.category();
    const sectorId = (await run.pool.query<{ id_sector: string }>(
      'insert into public.sector (nombre, provincia) values ($1, $2) returning id_sector', [`Sector ${run.runId}`, 'Provincia de prueba'])).rows[0]!.id_sector;
    run.registry.addRow('public.sector', sectorId);
    const one = async (sql: string, id: string) => (await run.pool.query<{ label: string }>(sql, [id])).rows[0]!.label;

    const expected: Array<[string, string, string]> = [
      ['empresa', company.companyId, await one('select nombre_comercial as label from public.empresa where id_empresa = $1', company.companyId)],
      ['reserva', booking.bookingId, booking.code],
      ['ticket_soporte', ticket.body.idTicket, ticket.body.codigo],
      ['usuario', household.profileId, await one("select nombres || ' ' || apellidos as label from public.usuario where id_usuario = $1", household.profileId)],
      ['sector', sectorId, `Sector ${run.runId}`],
      ['categoria_servicio', categoryId, await one('select nombre as label from public.categoria_servicio where id_categoria = $1', categoryId)],
    ];
    for (const [entity, id] of expected) await record(entity, id);
    await record('pago', booking.paymentId); // entidad fuera de alcance
    await record('parametro', null); // sin id

    const log = await request(app).get(api('/admin/bitacora')).set(await bearer(superadmin)).query({ idAdministrador: author.profileId, limite: 50 });
    expect(log.status).toBe(200);
    expect(log.body.total).toBe(8);
    const labelOf = (entity: string) => log.body.elementos.find((e: { entidad: string }) => e.entidad === entity).etiqueta;
    for (const [entity, , label] of expected) expect(labelOf(entity), entity).toBe(label);
    expect(labelOf('pago')).toBeNull();
    expect(labelOf('parametro')).toBeNull();
  }, 180_000);

  it('PR-124-013 · un registro borrado de entidad no personal usa el nombre guardado en su propia entrada; uno personal borrado o sin respaldo da null [BE-016]', async () => {
    const superadmin = await run.factory.admin('superadmin');
    const author = await run.factory.admin('operaciones');
    const audit = new AuditLogPg(run.pool);
    const gone = () => '00000000-0000-4000-8000-' + String(Math.floor(Math.random() * 1e12)).padStart(12, '0');
    const record = (entity: string, entityId: string, previousValue?: string, newValue?: string) =>
      audit.insert({ adminId: author.profileId, action: 'prueba_be016', entity, entityId, reason: 'Prueba BE-016', ...(previousValue ? { previousValue } : {}), ...(newValue ? { newValue } : {}) });
    const ids = { sector: gone(), company: gone(), booking: gone(), noBackup: gone(), user: gone(), staff: gone() };
    await record('sector', ids.sector, JSON.stringify({ nombre: 'Sector que ya no existe', provincia: 'X' }));
    await record('empresa', ids.company, JSON.stringify({ nombre: 'Anterior' }), JSON.stringify({ nombreComercial: 'Empresa borrada SRL', nombre: 'Otro' }));
    await record('reserva', ids.booking, JSON.stringify({ codigoReserva: 'PP-BORRADA' }));
    await record('categoria_servicio', ids.noBackup, 'texto que no es JSON');
    await record('usuario', ids.user, undefined, JSON.stringify({ nombre: 'Persona Eliminada' }));
    await record('personal', ids.staff, JSON.stringify({ nombre: 'Otra Persona' }));

    const log = await request(app).get(api('/admin/bitacora')).set(await bearer(superadmin)).query({ idAdministrador: author.profileId, limite: 50 });
    const labelOf = (id: string) => log.body.elementos.find((e: { idEntidad: string }) => e.idEntidad === id).etiqueta;
    expect(labelOf(ids.sector)).toBe('Sector que ya no existe');
    expect(labelOf(ids.company)).toBe('Empresa borrada SRL'); // el valor nuevo manda y nombreComercial va antes que nombre
    expect(labelOf(ids.booking)).toBe('PP-BORRADA');
    expect(labelOf(ids.noBackup)).toBeNull();
    expect(labelOf(ids.user)).toBeNull(); // personal: nunca se usa el respaldo
    expect(labelOf(ids.staff)).toBeNull();
  }, 180_000);

  it('PR-124-014 · una cuenta anonimizada sale con etiqueta null y la respuesta no trae su nombre ni su correo anteriores [BE-016]', async () => {
    const superadmin = await run.factory.admin('superadmin');
    const author = await run.factory.admin('operaciones');
    const household = await run.factory.household();
    // Nombre propio y fácil de reconocer (el de la fábrica comparte la marca de la corrida con otros nombres de la respuesta).
    await run.pool.query("update public.usuario set nombres = 'Zoila-' || id_usuario, apellidos = 'Quispe-' || id_usuario where id_usuario = $1", [household.profileId]);
    const [before] = (await run.pool.query<{ nombres: string; apellidos: string; correo: string }>(
      'select nombres, apellidos, correo from public.usuario where id_usuario = $1', [household.profileId])).rows;
    await new AuditLogPg(run.pool).insert({ adminId: author.profileId, action: 'prueba_be016', entity: 'usuario', entityId: household.profileId, reason: 'Prueba BE-016' });
    // Anonimización como la hace el borrado de cuenta (D-22): el correo pasa a eliminado+...@poppins.invalid.
    await run.pool.query("update public.usuario set nombres = 'Usuario', apellidos = 'eliminado', correo = 'eliminado+' || id_usuario || '@poppins.invalid' where id_usuario = $1", [household.profileId]);

    const log = await request(app).get(api('/admin/bitacora')).set(await bearer(superadmin)).query({ idAdministrador: author.profileId });
    expect(log.status).toBe(200);
    expect(log.body.elementos).toHaveLength(1);
    expect(log.body.elementos[0].etiqueta).toBeNull();
    const body = JSON.stringify(log.body);
    expect(body).not.toContain(before!.nombres);
    expect(body).not.toContain(before!.apellidos);
    expect(body).not.toContain(before!.correo);
  }, 180_000);
});
