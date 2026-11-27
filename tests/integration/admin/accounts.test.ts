import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../../../src/app.js';
import { crearContenedor, type Contenedor } from '../../../src/composition/container.js';
import { loggerNulo } from '../../../src/shared/log.js';
import type { TestAdmin } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Cuentas y administradores de punta a punta por HTTP (CP6.2, "Completo cuando"). */
let run: TestRunContext;
let container: Contenedor;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = crearContenedor(run.config);
  app = crearApp({ casos: container.casos, http: container.http, logger: loggerNulo });
}, 60_000);

afterAll(async () => {
  await container?.cerrar();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAdmin) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const auditActions = async (adminId: string, entityId: string) => (await run.pool.query<{ accion: string }>(
  'select accion from public.bitacora_auditoria where id_administrador = $1 and id_entidad_afectada = $2 order by fecha_creacion', [adminId, entityId])).rows.map((r) => r.accion);

describe('cuentas y administradores contra Supabase real', () => {
  it('PR-62-003 · tabla de verdad por HTTP: quién suspende a quién (superadmin, operaciones, soporte, finanzas × hogar, responsable, personal, administrador, superadmin), con la bitácora de cada suspensión [§6.2, §6.4, S2, S15, S18]', async () => {
    const company = await run.factory.certifiedCompany();
    // Otro responsable activo: así suspender al primero no choca con "último responsable activo".
    const spare = await run.factory.certifiedCompany();
    await run.pool.query('update public.responsable_empresa set id_empresa = $2 where id_responsable = $1', [spare.manager.profileId, company.companyId]);
    const targets = {
      hogar: (await run.factory.household()).profileId,
      responsable: company.manager.profileId,
      personal: (await run.factory.verifiedStaff(company)).profileId,
      administrador: (await run.factory.admin('soporte')).profileId,
    } as const;
    const otherSuper = await run.factory.admin('superadmin');
    const actors = {
      superadmin: await run.factory.admin('superadmin'),
      operaciones: await run.factory.admin('operaciones'),
      soporte: await run.factory.admin('soporte'),
      finanzas: await run.factory.admin('finanzas'),
    };
    // §6.2 y §6.4: quién puede suspender a cada objetivo.
    const allowed: Record<keyof typeof actors, readonly string[]> = {
      superadmin: ['hogar', 'responsable', 'personal', 'administrador'],
      operaciones: ['hogar', 'responsable', 'personal'],
      soporte: [],
      finanzas: [],
    };

    for (const [level, admin] of Object.entries(actors) as [keyof typeof actors, TestAdmin][]) {
      const h = await bearer(admin);
      for (const [role, id] of [...Object.entries(targets), ['administrador', otherSuper.profileId]] as [string, string][]) {
        const label = `${level} → ${role}${id === otherSuper.profileId ? ' (superadmin)' : ''}`;
        const res = await request(app).post(api(`/admin/cuentas/${role}/${id}/suspender`)).set(h);
        const can = allowed[level].includes(role) && id !== otherSuper.profileId;
        expect(res.status, label).toBe(can ? 200 : 403);
        if (!can) continue;
        expect(await auditActions(admin.profileId, id), label).toEqual(['suspender_cuenta']);
        expect((await request(app).post(api(`/admin/cuentas/${role}/${id}/reactivar`)).set(h)).status, `${label} reactivar`).toBe(200);
      }
    }
  }, 300_000);

  it('PR-62-004 · soporte consulta cuentas (lista con texto y detalle con tickets) pero no las gestiona; operaciones cambia credenciales y elimina un hogar sin historial [§6.4, D-22, S2, S15]', async () => {
    const household = await run.factory.household();
    const support = await bearer(await run.factory.admin('soporte'));
    const list = await request(app).get(api('/admin/cuentas')).set(support).query({ rol: 'hogar', q: household.email.toUpperCase() });
    expect(list.status).toBe(200);
    expect(list.body.elementos.map((c: { id: string }) => c.id)).toEqual([household.profileId]);
    const detail = await request(app).get(api(`/admin/cuentas/hogar/${household.profileId}`)).set(support);
    expect(detail.body).toMatchObject({ rol: 'hogar', estado: 'activa', tickets: [], totalReservas: 0 });
    expect((await request(app).patch(api(`/admin/cuentas/hogar/${household.profileId}/credenciales`)).set(support).send({ contrasena: 'NuevaClave2026' })).status).toBe(403);
    expect((await request(app).get(api(`/admin/cuentas/desconocido/${household.profileId}`)).set(support)).status).toBe(404);

    const operations = await run.factory.admin('operaciones');
    const ops = await bearer(operations);
    expect((await request(app).patch(api(`/admin/cuentas/hogar/${household.profileId}/credenciales`)).set(ops).send({ contrasena: 'NuevaClave2026' })).status).toBe(204);
    const removed = await request(app).delete(api(`/admin/cuentas/hogar/${household.profileId}`)).set(ops);
    expect(removed.body).toEqual({ resultado: 'eliminado' });
    expect(await auditActions(operations.profileId, household.profileId)).toEqual(['editar_credenciales', 'eliminar_cuenta']);
  }, 180_000);

  it('PR-62-005 · administradores: solo el superadmin crea (nunca superadmin) y cambia niveles; no se degrada al último superadmin; todo en la bitácora [§6.2, S2, S15]', async () => {
    const superadmin = await run.factory.admin('superadmin');
    const h = await bearer(superadmin);
    const email = `admin.${randomUUID().slice(0, 8)}.${run.runId}@pruebas.poppins.invalid`;
    const body = { nombres: 'Luis', apellidos: `[PRUEBA ${run.runId}] Mena`, correo: email, contrasena: 'Ejemplo2026', nivel: 'soporte', versionPolitica: `prueba-${run.runId}` };

    const operations = await run.factory.admin('operaciones');
    expect((await request(app).post(api('/admin/administradores')).set(await bearer(operations)).send(body)).status).toBe(403);
    expect((await request(app).post(api('/admin/administradores')).set(h).send({ ...body, nivel: 'superadmin' })).status).toBe(400);

    const created = await request(app).post(api('/admin/administradores')).set(h).send(body);
    expect(created.status).toBe(201);
    const adminId: string = created.body.id;
    const authId = (await run.pool.query<{ id_auth: string }>('select id_auth from public.administrador where id_administrador = $1', [adminId])).rows[0]!.id_auth;
    run.registry.addRow('public.administrador', adminId);
    run.registry.addAuthUser(authId);
    expect(created.body).toMatchObject({ rol: 'administrador', nivel: 'soporte', estado: null });

    const changed = await request(app).patch(api(`/admin/administradores/${adminId}/nivel`)).set(h).send({ nivel: 'finanzas' });
    expect(changed.status).toBe(200);
    expect(changed.body.nivel).toBe('finanzas');
    expect(await auditActions(superadmin.profileId, adminId)).toEqual(['crear_cuenta', 'cambiar_nivel_administrador']);

    // Hay más superadmins en la base (M-002 y las corridas), así que se prueba la regla con otro superadmin: 403.
    const other = await run.factory.admin('superadmin');
    const denied = await request(app).patch(api(`/admin/administradores/${other.profileId}/nivel`)).set(h).send({ nivel: 'operaciones' });
    expect(denied.status).toBe(403);
    // Degradarse a sí mismo con otros superadmins presentes sí se puede.
    const self = await request(app).patch(api(`/admin/administradores/${superadmin.profileId}/nivel`)).set(h).send({ nivel: 'operaciones' });
    expect(self.status).toBe(200);
    expect(self.body.nivel).toBe('operaciones');
  }, 180_000);
});
