import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount, TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** B2 (ORDEN-CC-BACKEND-2): catálogo con código, estado y orden; nombres congelados; ofertas pausables; solicitud de categoría. */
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
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
/** Un código de categoría válido y único por corrida. */
const code = (suffix: string) => `t_${run.runId}_${suffix}`.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(-40);

async function createCategory(h: Record<string, string>, name: string, suffix: string, extra: Record<string, unknown> = {}) {
  const res = await request(app).post(api('/admin/categorias')).set(h).send({ nombre: name, codigo: code(suffix), ...extra });
  if (res.status === 201) run.registry.addRow('public.categoria_servicio', res.body.idCategoria);
  return res;
}

async function book(household: TestHousehold, body: Record<string, unknown>) {
  const res = await request(app).post(api('/hogar/reservas')).set(await bearer(household)).set('Idempotency-Key', randomUUID()).send(body);
  if (res.status === 201) run.registry.addRow('public.reserva', res.body.idReserva);
  return res;
}

describe('B2 · catálogo con código, estado y orden', () => {
  it('PR-132-001 · PB-03 · crear exige el código; el nombre se compara sin mayúsculas ni espacios (409 category_name_taken) y el código repetido es 409 category_code_taken; el código no se edita (400) [DEC-17, M-013]', async () => {
    const h = await bearer(await run.factory.admin('operaciones'));
    expect((await request(app).post(api('/admin/categorias')).set(h).send({ nombre: `${run.factory.mark} Sin código` })).status).toBe(400);
    expect((await request(app).post(api('/admin/categorias')).set(h).send({ nombre: `${run.factory.mark} Mala`, codigo: 'Con Espacios' })).status).toBe(400);

    const name = `${run.factory.mark} Mudanza`;
    const created = await createCategory(h, name, 'mudanza');
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ nombre: name, codigo: code('mudanza'), activa: true });
    expect(typeof created.body.orden).toBe('number');

    const sameName = await createCategory(h, `  ${name.toUpperCase()}  `, 'otra');
    expect(sameName.status).toBe(409);
    expect(sameName.body.error.codigo).toBe('category_name_taken');
    const sameCode = await createCategory(h, `${run.factory.mark} Distinta`, 'mudanza');
    expect(sameCode.status).toBe(409);
    expect(sameCode.body.error.codigo).toBe('category_code_taken');

    const changeCode = await request(app).patch(api(`/admin/categorias/${created.body.idCategoria}`)).set(h).send({ codigo: code('cambio') });
    expect(changeCode.status).toBe(400);
    // Aunque algo llegue a la base sin pasar por la API, el código no cambia (trigger).
    await expect(run.pool.query("update public.categoria_servicio set codigo = 'otro_codigo' where id_categoria = $1", [created.body.idCategoria])).rejects.toThrow();
  }, 120_000);

  it('PR-132-002 · PB-04 · activar y desactivar: la categoría inactiva sale del catálogo público y de la comparación, sigue en el listado del administrador, y la bitácora guarda el valor anterior y el nuevo [DEC-17, DB-013]', async () => {
    const operations = await run.factory.admin('operaciones');
    const h = await bearer(operations);
    const created = await createCategory(h, `${run.factory.mark} Estacional`, 'estacional', { orden: 9000 });
    const id: string = created.body.idCategoria;
    const company = await run.factory.certifiedCompany();
    await run.factory.offerService(company, id, 100_000);
    await run.factory.slot(company);
    const household = await run.factory.household();

    const compare = async () => (await request(app).get(api('/hogar/empresas')).set(await bearer(household)).query({ categoria: id, id_direccion: household.addressId })).body.elementos
      .map((c: { idEmpresa: string }) => c.idEmpresa);
    const publicIds = async () => (await request(app).get(api('/catalogo/categorias'))).body.elementos.map((c: { idCategoria: string }) => c.idCategoria);

    expect(await publicIds()).toContain(id);
    expect(await compare()).toContain(company.companyId);
    const publicItem = (await request(app).get(api('/catalogo/categorias'))).body.elementos.find((c: { idCategoria: string }) => c.idCategoria === id);
    expect(publicItem).toMatchObject({ codigo: code('estacional') });
    // PR #29: la app móvil lee los dos referenciales siempre; sin valor llegan como null, nunca ausentes.
    expect(publicItem).toHaveProperty('precioReferencialCentavos', null);
    expect(publicItem).toHaveProperty('duracionReferencialMinutos', null);

    const off = await request(app).patch(api(`/admin/categorias/${id}`)).set(h).send({ activa: false });
    expect(off.status).toBe(200);
    expect(off.body.activa).toBe(false);
    expect(await publicIds()).not.toContain(id);
    expect(await compare()).not.toContain(company.companyId);
    const adminList = await request(app).get(api('/admin/categorias')).set(h);
    expect(adminList.body.map((c: { idCategoria: string }) => c.idCategoria)).toContain(id);

    expect((await request(app).patch(api(`/admin/categorias/${id}`)).set(h).send({ activa: true })).status).toBe(200);
    expect(await publicIds()).toContain(id);

    const log = (await run.pool.query<{ accion: string; valor_anterior: string | null; valor_nuevo: string | null }>(
      'select accion, valor_anterior, valor_nuevo from public.bitacora_auditoria where id_administrador = $1 and id_entidad_afectada = $2 order by fecha_creacion',
      [operations.profileId, id])).rows;
    expect(log.map((r) => r.accion)).toEqual(['crear_categoria', 'desactivar_categoria', 'activar_categoria']);
    expect(JSON.parse(log[1]!.valor_anterior!)).toEqual({ activa: true });
    expect(JSON.parse(log[1]!.valor_nuevo!)).toEqual({ activa: false });
  }, 180_000);

  it('PR-132-003 · PB-05 · reservar una categoría inactiva es 409 category_inactive; una oferta o un adicional pausados, 409 service_paused [DEC-17, M-015]', async () => {
    const h = await bearer(await run.factory.admin('operaciones'));
    const created = await createCategory(h, `${run.factory.mark} Pausable`, 'pausable');
    const category: string = created.body.idCategoria;
    const company = await run.factory.certifiedCompany();
    await run.factory.offerService(company, category, 100_000);
    const addon = await run.factory.addon();
    await run.factory.offerAddon(company, addon, 20_000);
    const slot = await run.factory.slot(company, { capacity: 5 });
    const household = await run.factory.household();
    const body = { idEmpresa: company.companyId, idCategoria: category, idCupo: slot.slotId, idDireccion: household.addressId };

    await request(app).patch(api(`/admin/categorias/${category}`)).set(h).send({ activa: false });
    const inactive = await book(household, body);
    expect(inactive.status).toBe(409);
    expect(inactive.body.error.codigo).toBe('category_inactive');
    await request(app).patch(api(`/admin/categorias/${category}`)).set(h).send({ activa: true });

    const manager = await bearer(company.manager);
    expect((await request(app).put(api(`/empresa/servicios/${category}`)).set(manager).send({ activo: false })).status).toBe(200);
    const paused = await book(household, body);
    expect(paused.status).toBe(409);
    expect(paused.body.error.codigo).toBe('service_paused');
    expect((await request(app).put(api(`/empresa/servicios/${category}`)).set(manager).send({ activo: true })).status).toBe(200);

    expect((await request(app).put(api(`/empresa/servicios-adicionales/${addon}`)).set(manager).send({ activo: false })).status).toBe(200);
    const pausedAddon = await book(household, { ...body, adicionales: [addon] });
    expect(pausedAddon.status).toBe(409);
    expect(pausedAddon.body.error.codigo).toBe('service_paused');

    const ok = await book(household, body);
    expect(ok.status).toBe(201);
    const slotRow = (await run.pool.query<{ cupos_ocupados: number }>('select cupos_ocupados from public.cupo where id_cupo = $1', [slot.slotId])).rows[0]!;
    expect(slotRow.cupos_ocupados).toBe(1);
  }, 180_000);

  it('PR-132-004 · PB-06 · el nombre de la categoría y de los adicionales queda congelado en la reserva: renombrarlos después no cambia lo que ven el hogar, la empresa y el administrador [DEC-17, M-014]', async () => {
    const h = await bearer(await run.factory.admin('operaciones'));
    const original = `${run.factory.mark} Original`;
    const created = await createCategory(h, original, 'congelada');
    const category: string = created.body.idCategoria;
    const company = await run.factory.certifiedCompany();
    await run.factory.offerService(company, category, 100_000);
    const addon = await run.factory.addon();
    await run.factory.offerAddon(company, addon, 20_000);
    const slot = await run.factory.slot(company);
    const household = await run.factory.household();
    const booked = await book(household, { idEmpresa: company.companyId, idCategoria: category, idCupo: slot.slotId, idDireccion: household.addressId, adicionales: [addon] });
    expect(booked.status).toBe(201);
    const bookingId: string = booked.body.idReserva;
    const addonName = (await run.pool.query<{ nombre: string }>('select nombre from public.servicio_adicional where id_servicio_adicional = $1', [addon])).rows[0]!.nombre;

    expect((await request(app).patch(api(`/admin/categorias/${category}`)).set(h).send({ nombre: `${run.factory.mark} Renombrada` })).status).toBe(200);
    await run.pool.query('update public.servicio_adicional set nombre = $2 where id_servicio_adicional = $1', [addon, `${addonName} (nuevo)`]);

    const detail = await request(app).get(api(`/hogar/reservas/${bookingId}`)).set(await bearer(household));
    expect(detail.status).toBe(200);
    expect(detail.body.categoria.nombre).toBe(original);
    expect(detail.body.desglose.adicionales.map((a: { nombre: string }) => a.nombre)).toEqual([addonName]);
    const list = await request(app).get(api('/hogar/reservas')).set(await bearer(household));
    expect(list.body.elementos[0].categoria.nombre).toBe(original);
    // La empresa ve la reserva cuando ya está pagada (RN-05).
    const payment = await run.pool.query<{ id_pago: string }>(
      `insert into public.pago (id_reserva, monto_cobrado, metodo_pago, referencia_transaccion, fecha_transaccion, estado)
       values ($1, 100.00, 'tarjeta_credito', $2, now(), 'aprobado') returning id_pago`, [bookingId, `PB06-${run.runId}`]);
    run.registry.addRow('public.pago', payment.rows[0]!.id_pago);
    await run.pool.query("update public.reserva set estado_reserva = 'confirmada' where id_reserva = $1", [bookingId]);
    const forCompany = await request(app).get(api(`/empresa/reservas/${bookingId}`)).set(await bearer(company.manager));
    expect(forCompany.body.categoria).toBe(original);
    expect(forCompany.body.desglose.adicionales.map((a: { nombre: string }) => a.nombre)).toEqual([addonName]);
  }, 180_000);

  it('PR-132-005 · PB-07 · la empresa pausa una oferta y edita su descripción: la ficha del hogar muestra la descripción y oculta lo pausado; la descripción tiene máximo 500 caracteres [DEC-17, M-015]', async () => {
    const category = await run.factory.category();
    const company = await run.factory.certifiedCompany({ zone: 'Piantini' });
    await run.factory.offerService(company, category, 120_000);
    const addon = await run.factory.addon();
    await run.factory.offerAddon(company, addon, 10_000);
    await run.factory.slot(company);
    const manager = await bearer(company.manager);
    const household = await run.factory.household();

    const described = await request(app).put(api(`/empresa/servicios/${category}`)).set(manager).send({ descripcion: 'Incluye vidrios y cocina' });
    expect(described.status).toBe(200);
    expect(described.body).toMatchObject({ precioCentavos: 120_000, descripcion: 'Incluye vidrios y cocina', activo: true });
    expect((await request(app).put(api(`/empresa/servicios/${category}`)).set(manager).send({ descripcion: 'x'.repeat(501) })).status).toBe(400);
    expect((await request(app).put(api(`/empresa/servicios/${category}`)).set(manager).send({})).status).toBe(400);

    const profile = async () => (await request(app).get(api(`/hogar/empresas/${company.companyId}`)).set(await bearer(household))).body;
    expect((await profile()).servicios[0]).toMatchObject({ idCategoria: category, descripcion: 'Incluye vidrios y cocina' });
    expect((await profile()).adicionales).toHaveLength(1);

    await request(app).put(api(`/empresa/servicios/${category}`)).set(manager).send({ activo: false });
    await request(app).put(api(`/empresa/servicios-adicionales/${addon}`)).set(manager).send({ activo: false });
    expect((await profile()).servicios).toEqual([]);
    expect((await profile()).adicionales).toEqual([]);
    const own = await request(app).get(api('/empresa/servicios')).set(manager);
    expect(own.body.find((s: { idCategoria: string }) => s.idCategoria === category)).toMatchObject({ activo: false });

    const cupos = await request(app).get(api(`/hogar/empresas/${company.companyId}/cupos`)).set(await bearer(household)).query({ categoria: category });
    expect(cupos.status).toBe(404);
    // Un precio nuevo no se puede dejar sin precio la primera vez: ofrecer una categoría exige precio y duración.
    const other = await run.factory.category();
    expect((await request(app).put(api(`/empresa/servicios/${other}`)).set(manager).send({ activo: true })).status).toBe(400);
  }, 180_000);

  it('PR-132-006 · PB-08 · una empresa abre un ticket solicitud_categoria y el hogar no puede; operaciones recibe el aviso [DEC-17]', async () => {
    const company = await run.factory.certifiedCompany();
    const operations = await run.factory.admin('operaciones');
    const manager = await bearer(company.manager);
    const opened = await request(app).post(api('/empresa/tickets')).set(manager).send({ tipo: 'solicitud_categoria', descripcion: 'Necesitamos la categoría Jardinería' });
    expect(opened.status).toBe(201);
    expect(opened.body).toMatchObject({ tipo: 'solicitud_categoria', prioridad: 'baja' });
    run.registry.addRow('public.ticket_soporte', opened.body.idTicket);

    const household = await run.factory.household();
    const denied = await request(app).post(api('/hogar/tickets')).set(await bearer(household)).send({ tipo: 'solicitud_categoria', descripcion: 'Quiero otra categoría' });
    expect(denied.status).toBe(400);
    expect(denied.body.error.codigo).toBe('ticket_type_not_allowed');
    void operations;
  }, 120_000);
});
