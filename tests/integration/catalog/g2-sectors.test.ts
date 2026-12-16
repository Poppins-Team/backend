import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BACKEND-3 G2 contra la base local: catálogo de sectores (PB-33) y comparación por `id_sector` (PB-34). */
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
/** Un nombre de sector único por corrida (el catálogo es global). */
const name = (s: string) => `${s} ${run.runId}`;

async function createSector(h: Record<string, string>, body: Record<string, unknown>) {
  const res = await request(app).post(api('/admin/sectores')).set(h).send(body);
  if (res.status === 201) run.registry.addRow('public.sector', res.body.idSector);
  return res;
}

async function auditOf(sectorId: string) {
  return (await run.pool.query<{ accion: string; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null }>(
    `select accion, valor_anterior, valor_nuevo, motivo from public.bitacora_auditoria
      where entidad_afectada = 'sector' and id_entidad_afectada = $1 order by fecha_creacion, accion`, [sectorId])).rows;
}

describe('BACKEND-3 · G2 sectores', () => {
  it('PR-142-001 · PB-33 · CRUD de sectores con motivo y bitácora; repetido normalizado en la misma provincia → 409; solo superadmin y operaciones; la lista pública solo trae los activos, por nombre [DEC-08, BACKEND-3 §3.4]', async () => {
    const operations = await bearer(await run.factory.admin('operaciones'));
    const superadmin = await bearer(await run.factory.admin('superadmin'));

    for (const level of ['soporte', 'finanzas'] as const) {
      const h = await bearer(await run.factory.admin(level));
      expect((await createSector(h, { nombre: name('Nunca'), provincia: 'Santiago', motivo: 'No debe poder' })).status, level).toBe(403);
      expect((await request(app).get(api('/admin/sectores')).set(h)).status, `${level} lista`).toBe(403);
    }
    expect((await createSector(operations, { nombre: name('Sin motivo'), provincia: 'Santiago' })).status).toBe(400);

    const created = await createSector(operations, { nombre: `  Ensanche   ${name('Quisqueya')} `, provincia: 'Distrito Nacional', motivo: 'Lo piden las empresas' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ nombre: `Ensanche ${name('Quisqueya')}`, provincia: 'Distrito Nacional', activo: true });
    const id: string = created.body.idSector;

    // El mismo sector escrito de otra forma (prefijo, mayúsculas, acentos) en la misma provincia.
    const repeated = await createSector(superadmin, { nombre: name('QUISQUEYA').toUpperCase(), provincia: 'distrito nacional', motivo: 'Probar el repetido' });
    expect(repeated.status).toBe(409);
    expect(repeated.body.error.codigo).toBe('sector_name_taken');
    // El mismo nombre en otra provincia sí es otro sector.
    const other = await createSector(superadmin, { nombre: name('Quisqueya'), provincia: 'Santiago', motivo: 'Existe también en Santiago' });
    expect(other.status).toBe(201);

    const publicList = async (query: Record<string, string> = {}) =>
      (await request(app).get(api('/catalogo/sectores')).query({ q: run.runId, ...query })).body.elementos as { idSector: string; nombre: string; provincia: string }[];
    expect((await publicList()).map((s) => s.idSector)).toEqual([id, other.body.idSector]);
    expect((await publicList({ provincia: 'santiago' })).map((s) => s.idSector)).toEqual([other.body.idSector]);
    expect((await publicList({ q: `quisqueya ${run.runId}`.toUpperCase() })).length).toBe(2);

    const off = await request(app).patch(api(`/admin/sectores/${id}`)).set(operations).send({ activo: false, motivo: 'Se une con otro sector' });
    expect(off.status).toBe(200);
    expect(off.body.activo).toBe(false);
    expect((await publicList()).map((s) => s.idSector)).toEqual([other.body.idSector]);
    const adminList = await request(app).get(api('/admin/sectores')).set(operations).query({ q: run.runId, activo: 'false' });
    expect(adminList.body.elementos.map((s: { idSector: string }) => s.idSector)).toEqual([id]);

    const renamed = await request(app).patch(api(`/admin/sectores/${id}`)).set(operations).send({ nombre: name('Quisqueya Norte'), motivo: 'Nombre oficial' });
    expect(renamed.status).toBe(200);
    expect((await request(app).patch(api(`/admin/sectores/${other.body.idSector}`)).set(operations)
      .send({ provincia: 'Distrito Nacional', nombre: name('Quisqueya Norte'), motivo: 'Probar el repetido' })).status).toBe(409);

    const removed = await request(app).delete(api(`/admin/sectores/${other.body.idSector}`)).set(superadmin).send({ motivo: 'Creado de prueba' });
    expect(removed.status).toBe(204);
    expect((await request(app).get(api(`/admin/sectores/${other.body.idSector}`)).set(superadmin)).status).toBe(404);

    expect(await auditOf(id)).toEqual([
      { accion: 'crear_sector', valor_anterior: null, valor_nuevo: JSON.stringify({ nombre: `Ensanche ${name('Quisqueya')}`, provincia: 'Distrito Nacional', activo: true }), motivo: 'Lo piden las empresas' },
      { accion: 'desactivar_sector', valor_anterior: '{"activo":true}', valor_nuevo: '{"activo":false}', motivo: 'Se une con otro sector' },
      { accion: 'editar_sector', valor_anterior: JSON.stringify({ nombre: `Ensanche ${name('Quisqueya')}` }), valor_nuevo: JSON.stringify({ nombre: name('Quisqueya Norte') }), motivo: 'Nombre oficial' },
    ]);
    expect((await auditOf(other.body.idSector)).map((a) => [a.accion, a.motivo])).toEqual([['crear_sector', 'Existe también en Santiago'], ['eliminar_sector', 'Creado de prueba']]);
  }, 120_000);

  it('PR-142-002 · PB-34 · zona y dirección con idSector: toman el nombre del catálogo y la comparación encuentra a la empresa por id_sector aunque cambie el texto; un sector en uso no se borra (409 has_history) y uno inactivo no se puede escoger (404) [DEC-08, D-4, BACKEND-3 §3.6]', async () => {
    const operations = await bearer(await run.factory.admin('operaciones'));
    const sector = (await createSector(operations, { nombre: name('Bella Vista Sur'), provincia: 'Distrito Nacional', motivo: 'Sector para la prueba' })).body;

    const company = await run.factory.certifiedCompany({ zone: 'Otra zona sin relación' });
    const category = await run.factory.category();
    await run.factory.offerService(company, category, 150_000);
    await run.factory.slot(company);
    const manager = await bearer(company.manager);
    const zone = await request(app).post(api('/empresa/zonas')).set(manager).send({ idSector: sector.idSector });
    expect(zone.status).toBe(201);
    run.registry.addRow('public.zona_empresa', zone.body.idZona);
    expect(zone.body).toMatchObject({ zona: name('Bella Vista Sur'), provincia: 'Distrito Nacional', idSector: sector.idSector });

    const household = await run.factory.household({ sector: 'Texto que no coincide' });
    const hh = await bearer(household);
    const address = await request(app).post(api('/hogar/direcciones')).set(hh).send({ calle: 'Calle 5 #3', ciudad: 'Santo Domingo', idSector: sector.idSector });
    expect(address.status).toBe(201);
    run.registry.addRow('public.direccion', address.body.idDireccion);
    expect(address.body).toMatchObject({ sector: name('Bella Vista Sur'), idSector: sector.idSector });

    const compare = async (addressId: string) => (await request(app).get(api('/hogar/empresas')).set(hh)
      .query({ categoria: category, id_direccion: addressId })).body.elementos.map((c: { idEmpresa: string }) => c.idEmpresa);
    expect(await compare(address.body.idDireccion)).toContain(company.companyId);
    // Por id: aunque el texto de la zona ya no se parezca, la empresa sigue apareciendo.
    await run.pool.query('update public.zona_empresa set zona = $2 where id_zona_empresa = $1', [zone.body.idZona, 'Texto cambiado a mano']);
    expect(await compare(address.body.idDireccion)).toContain(company.companyId);
    // Sin idSector en la dirección, la comparación sigue por texto: la dirección de la fábrica no coincide.
    expect(await compare(household.addressId)).not.toContain(company.companyId);

    // Cambiar el texto de la dirección sin idSector la desliga del catálogo.
    const unlinked = await request(app).patch(api(`/hogar/direcciones/${address.body.idDireccion}`)).set(hh).send({ sector: 'Otro texto' });
    expect(unlinked.body.idSector).toBeNull();

    const inUse = await request(app).delete(api(`/admin/sectores/${sector.idSector}`)).set(operations).send({ motivo: 'Intento borrar en uso' });
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.codigo).toBe('has_history');
    expect(inUse.body.error.detalles).toEqual({ dependencias: ['zona_empresa'], alternativa: 'desactivar' });

    await request(app).patch(api(`/admin/sectores/${sector.idSector}`)).set(operations).send({ activo: false, motivo: 'Se retira de la lista' });
    const inactive = await request(app).post(api('/empresa/zonas')).set(manager).send({ idSector: sector.idSector });
    expect(inactive.status).toBe(404);
    expect(inactive.body.error.codigo).toBe('sector_not_found');
    expect((await request(app).post(api('/empresa/zonas')).set(manager).send({ zona: 'Solo texto' })).status).toBe(400);
  }, 120_000);
});
