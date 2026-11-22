import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createRecordAudit } from '../../../src/application/audit/record-audit.js';
import { createAccountService } from '../../../src/application/identity/accounts.js';
import { createAuthenticate } from '../../../src/application/identity/authenticate.js';
import type { AccountService } from '../../../src/application/identity/contract.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { crearApp } from '../../../src/app.js';
import { crearContenedor, type Contenedor } from '../../../src/composition/container.js';
import { crearClienteServicio } from '../../../src/infrastructure/adapters/supabase/client.js';
import { UnidadDeTrabajoPg } from '../../../src/infrastructure/db/unit-of-work.pg.js';
import { AuditLogPg } from '../../../src/infrastructure/repositories/audit/audit-log.pg.js';
import { AccountHistoryPg } from '../../../src/infrastructure/repositories/identity/account-history.pg.js';
import { AccountsPg } from '../../../src/infrastructure/repositories/identity/accounts.pg.js';
import { ActorProfilesPg } from '../../../src/infrastructure/repositories/identity/actor-profiles.pg.js';
import { loggerNulo } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { signIn } from '../../support/sessions.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * Servicio de cuentas contra Supabase Auth real y la base real (CP2.3, "Completo cuando"). Las acciones de
 * administradores de prueba dejan filas en la bitácora (solo inserción, RS-21): esos administradores se anonimizan
 * al limpiar. Las cuentas creadas por el servicio dejan su consentimiento con `version_politica = prueba-<corrida>`
 * (poppins_api no puede borrar consentimientos); su `id_auth` queda nulo al borrarse la credencial.
 */
let run: TestRunContext;
let service: AccountService;
let container: Contenedor;
let app: Express;

const policyVersion = () => `prueba-${run.runId}`;
const PASSWORD = 'Clave-Prueba-2026'; // gitleaks:allow (ficticia)

/** Actor real a partir de una cuenta de fábrica (lo que armaría el middleware con su token). */
async function actorOf(account: TestAccount): Promise<ActorContext> {
  const authenticate = createAuthenticate({ tokenVerifier: run.adapters.verificadorToken, profiles: new ActorProfilesPg(run.pool) });
  const result = await authenticate((await run.factory.session(account)).accessToken);
  if (result.kind !== 'actor') throw new Error('sin actor');
  return result.actor;
}

async function authUserByEmail(email: string): Promise<{ id: string; email?: string } | undefined> {
  const admin = crearClienteServicio({ url: run.config.supabase.url, llaveServiceRole: run.config.supabase.llaveServiceRole }).auth.admin;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const found = data.users.find((u) => u.email === email);
    if (found || data.users.length < 1000) return found ? { id: found.id, ...(found.email ? { email: found.email } : {}) } : undefined;
  }
}

beforeAll(async () => {
  run = await startTestRun();
  service = createAccountService({
    auth: run.adapters.administradorAuth,
    accounts: new AccountsPg(run.pool),
    history: new AccountHistoryPg(run.pool),
    unitOfWork: new UnidadDeTrabajoPg(run.pool),
    audit: createRecordAudit({ auditLog: new AuditLogPg(run.pool), logger: loggerNulo }),
    confirmEmailOnCreate: true,
  });
  container = crearContenedor(run.config);
  app = crearApp({ casos: container.casos, http: container.http, logger: loggerNulo });
}, 60_000);

afterAll(async () => {
  await container?.cerrar();
  await run.finish();
}, 120_000);

describe('servicio de cuentas contra Supabase real', () => {
  it('PR-23-016 · si el perfil no se puede guardar (zona de otra empresa), la credencial recién creada se borra de Auth [§6.3, CP2.3]', async () => {
    const mine = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const email = `personal.rollback.${run.runId}@pruebas.poppins.invalid`.toLowerCase();

    await expect(service.create(await actorOf(mine.manager), {
      role: 'personal', email, password: PASSWORD, firstNames: 'Personal', lastNames: 'Rollback', policyVersion: policyVersion(), zoneId: other.zoneId,
    })).rejects.toMatchObject({ estadoHttp: 400, codigo: 'zona_invalida' });
    expect(await authUserByEmail(email)).toBeUndefined();
  }, 120_000);

  it('PR-23-017 · crear una cuenta deja credencial, perfil y consentimiento coherentes; un correo repetido no deja credencial huérfana [§6.3, RN-14, RS-01]', async () => {
    const company = await run.factory.certifiedCompany();
    const actor = await actorOf(company.manager);
    const email = `personal.nuevo.${run.runId}@pruebas.poppins.invalid`.toLowerCase();
    const { authId, profileId } = await service.create(actor, {
      role: 'personal', email, password: PASSWORD, firstNames: 'Personal', lastNames: 'Nuevo', policyVersion: policyVersion(), zoneId: company.zoneId,
    });
    run.registry.addAuthUser(authId);
    run.registry.addRow('public.personal', profileId);

    expect((await run.adapters.administradorAuth.obtener(authId))?.appMetadata).toEqual({ rol: 'personal', id_perfil: profileId });
    const row = (await run.pool.query<{ correo: string; id_auth: string; estado_verificacion: string }>(
      'select correo, id_auth, estado_verificacion from public.personal where id_personal = $1', [profileId])).rows[0];
    expect(row).toEqual({ correo: email, id_auth: authId, estado_verificacion: 'pendiente' });
    const consent = (await run.pool.query<{ rol: string; canal: string }>(
      'select rol, canal from interno.consentimiento where id_auth = $1 and version_politica = $2', [authId, policyVersion()])).rows;
    expect(consent).toEqual([{ rol: 'personal', canal: 'alta_por_empresa' }]);

    await expect(service.create(actor, {
      role: 'personal', email, password: PASSWORD, firstNames: 'Otro', lastNames: 'Igual', policyVersion: policyVersion(), zoneId: company.zoneId,
    })).rejects.toMatchObject({ estadoHttp: 409, codigo: 'cuenta_no_creada' });
    expect((await authUserByEmail(email))?.id).toBe(authId);
  }, 120_000);

  it('PR-23-018 · un superadmin edita el correo de un hogar: queda igual en Auth y en el perfil, y la acción queda en la bitácora [§6.3, S15, D-24]', async () => {
    const superadmin = await run.factory.admin('superadmin');
    const household = await run.factory.household();
    const newEmail = `hogar.cambiado.${run.runId}@pruebas.poppins.invalid`.toLowerCase();

    await service.editCredentials(await actorOf(superadmin), { role: 'hogar', profileId: household.profileId }, { email: newEmail });
    expect((await run.adapters.administradorAuth.obtener(household.authId))?.correo).toBe(newEmail);
    expect((await run.pool.query('select correo from public.usuario where id_usuario = $1', [household.profileId])).rows[0]).toEqual({ correo: newEmail });
    const log = await run.pool.query('select accion, entidad_afectada from public.bitacora_auditoria where id_administrador = $1 and id_entidad_afectada = $2',
      [superadmin.profileId, household.profileId]);
    expect(log.rows).toEqual([{ accion: 'editar_credenciales', entidad_afectada: 'usuario' }]);
  }, 120_000);

  it('PR-23-019 · suspender revoca: el token emitido antes deja de pasar la sesión activa y la autenticación responde 403; reactivar lo devuelve [S18, RS-04]', async () => {
    const operations = await run.factory.admin('operaciones');
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const { accessToken } = await run.factory.session(staff);
    const opsActor = await actorOf(operations);
    const authenticate = createAuthenticate({ tokenVerifier: run.adapters.verificadorToken, profiles: new ActorProfilesPg(run.pool) });

    await service.suspend(opsActor, { role: 'personal', profileId: staff.profileId });
    expect(await run.adapters.administradorAuth.sesionActiva(accessToken)).toBe(false);
    await expect(authenticate(accessToken)).rejects.toMatchObject({ estadoHttp: 403, codigo: 'cuenta_suspendida' });
    await expect(signIn({ supabaseUrl: run.config.supabase.url, anonKey: run.config.supabase.llaveAnonima }, staff.email, staff.password)).rejects.toThrow();

    await service.reactivate(opsActor, { role: 'personal', profileId: staff.profileId });
    const fresh = await signIn({ supabaseUrl: run.config.supabase.url, anonKey: run.config.supabase.llaveAnonima }, staff.email, staff.password);
    expect((await authenticate(fresh.accessToken)).kind).toBe('actor');
  }, 120_000);

  it('PR-23-020 · eliminar: sin historial borra perfil y credencial; con historial (una reserva) anonimiza, suspende y borra la credencial [D-22, RS-17]', async () => {
    const operations = await run.factory.admin('operaciones');
    const opsActor = await actorOf(operations);
    const fresh = await run.factory.household();
    const booked = await run.factory.household();
    await run.factory.booking('agendada', { household: booked });

    expect(await service.remove(opsActor, { role: 'hogar', profileId: fresh.profileId })).toEqual({ outcome: 'deleted' });
    expect((await run.pool.query('select 1 from public.usuario where id_usuario = $1', [fresh.profileId])).rowCount).toBe(0);
    expect(await run.adapters.administradorAuth.obtener(fresh.authId)).toBeNull();

    expect(await service.remove(opsActor, { role: 'hogar', profileId: booked.profileId })).toEqual({ outcome: 'anonymized' });
    const row = (await run.pool.query('select nombres, correo, estado_cuenta, id_auth from public.usuario where id_usuario = $1', [booked.profileId])).rows[0];
    expect(row).toEqual({ nombres: 'Usuario eliminado', correo: `eliminado+${booked.profileId}@poppins.invalid`, estado_cuenta: 'suspendida', id_auth: null });
    expect((await run.pool.query('select 1 from public.direccion where id_usuario = $1', [booked.profileId])).rowCount).toBe(0);
    expect((await run.pool.query('select 1 from public.reserva where id_usuario = $1', [booked.profileId])).rowCount).toBe(1);
    expect(await run.adapters.administradorAuth.obtener(booked.authId)).toBeNull();
  }, 120_000);

  it('PR-23-021 · PATCH /yo/credenciales con la app real: 400 con un campo de más; 204 cambia la contraseña y cierra las demás sesiones [RS-08, RS-03, CP2.3]', async () => {
    const household = await run.factory.household();
    const config = { supabaseUrl: run.config.supabase.url, anonKey: run.config.supabase.llaveAnonima };
    const current = (await run.factory.session(household)).accessToken;
    const other = (await signIn(config, household.email, household.password)).accessToken;

    const extra = await request(app).patch('/api/v1/yo/credenciales').set('Authorization', `Bearer ${current}`).send({ contrasena: 'Nueva-Clave-2027', rol: 'administrador' });
    expect(extra.status).toBe(400);
    expect(extra.body.error.codigo).toBe('validacion');

    await request(app).patch('/api/v1/yo/credenciales').set('Authorization', `Bearer ${current}`).send({ contrasena: 'Nueva-Clave-2027' }).expect(204);
    await expect(signIn(config, household.email, household.password)).rejects.toThrow();
    // RS-03: las demás sesiones quedan cerradas. Supabase cierra también la actual al cambiar la contraseña desde el
    // backend: la app vuelve a iniciar sesión con la contraseña nueva.
    expect(await run.adapters.administradorAuth.sesionActiva(other)).toBe(false);
    const a = (await signIn(config, household.email, 'Nueva-Clave-2027')).accessToken;
    const b = (await signIn(config, household.email, 'Nueva-Clave-2027')).accessToken;

    await request(app).post('/api/v1/yo/cerrar-sesiones').set('Authorization', `Bearer ${a}`).send({ alcance: 'otras' }).expect(204);
    expect([await run.adapters.administradorAuth.sesionActiva(a), await run.adapters.administradorAuth.sesionActiva(b)]).toEqual([true, false]);
    await request(app).post('/api/v1/yo/cerrar-sesiones').set('Authorization', `Bearer ${a}`).send({ alcance: 'global' }).expect(204);
    const after = await request(app).patch('/api/v1/yo/credenciales').set('Authorization', `Bearer ${a}`).send({ contrasena: 'Otra-Clave-2028' });
    expect(after.status).toBe(401);
    expect(after.body.error.codigo).toBe('sesion_revocada');
  }, 120_000);
});
