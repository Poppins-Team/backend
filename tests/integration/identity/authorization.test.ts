import express, { Router, type Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuthenticate } from '../../../src/application/identity/authenticate.js';
import { createAuthorize } from '../../../src/application/identity/authorize.js';
import { createCheckActiveSession } from '../../../src/application/identity/check-active-session.js';
import { levelsFor } from '../../../src/domain/identity/authorization.js';
import { ActorProfilesPg } from '../../../src/infrastructure/repositories/identity/actor-profiles.pg.js';
import { ManagerActivationPg } from '../../../src/infrastructure/repositories/identity/manager-activation.pg.js';
import { correlacion } from '../../../src/interfaces/http/middlewares/correlation.js';
import { manejadorErrores } from '../../../src/interfaces/http/middlewares/error-handler.js';
import { getActor } from '../../../src/interfaces/http/request-context.js';
import { mountRoutes } from '../../../src/interfaces/http/routes/mount.js';
import { route } from '../../../src/interfaces/http/routes/route.js';
import { loggerNulo } from '../../../src/shared/log.js';
import { signIn } from '../../support/sessions.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** CP2.2 contra el proyecto real: puertas de estado (D-30), activación perezosa y aal2 (D-34). */
let run: TestRunContext;
let app: Express;

const actorHandler: Parameters<typeof route>[0]['handler'] = (_req, res) => { res.json(getActor(res)); };

beforeAll(async () => {
  run = await startTestRun();
  const identity = {
    authenticate: createAuthenticate({ tokenVerifier: run.adapters.verificadorToken, profiles: new ActorProfilesPg(run.pool) }),
    authorize: createAuthorize({ managerActivation: new ManagerActivationPg(run.pool) }),
    checkActiveSession: createCheckActiveSession({ authAdmin: run.adapters.administradorAuth }),
  };
  const router = Router();
  mountRoutes(router, [
    route({ method: 'get', path: '/empresa-prueba', roles: ['responsable'], handler: actorHandler }),
    route({ method: 'post', path: '/empresa-prueba', roles: ['responsable'], handler: actorHandler }),
    route({ method: 'get', path: '/verificacion-prueba', roles: ['responsable'], gate: 'pending-company-read', handler: actorHandler }),
    route({ method: 'get', path: '/personal-prueba', roles: ['personal'], handler: actorHandler }),
    route({ method: 'get', path: '/admin/pagos-prueba', roles: ['administrador'], levels: levelsFor('view_payments'), aal2: true, handler: actorHandler }),
    route({ method: 'get', path: '/admin/bitacora-prueba', roles: ['administrador'], levels: levelsFor('view_audit_log'), aal2: true, handler: actorHandler }),
  ], identity);
  app = express();
  app.use(correlacion());
  app.use(express.json());
  app.use('/api/v1', router);
  app.use(manejadorErrores(loggerNulo));
}, 60_000);

afterAll(async () => {
  await run.finish();
}, 120_000);

const managerState = async (id: string) => (await run.pool.query<{ estado_cuenta: string; activado: boolean }>(
  'select estado_cuenta, fecha_activacion is not null as activado from public.responsable_empresa where id_responsable = $1', [id])).rows[0];

describe('autorización contra Supabase real', () => {
  it('PR-22-016 · un responsable invitado de una empresa certificada se activa en su primer acceso y queda activo en la base [D-30]', async () => {
    const company = await run.factory.certifiedCompany();
    await run.pool.query("update public.responsable_empresa set estado_cuenta = 'invitado', fecha_activacion = null where id_responsable = $1", [company.manager.profileId]);
    const { accessToken } = await run.factory.session(company.manager);

    const res = await request(app).get('/api/v1/empresa-prueba').set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.accountStatus).toBe('active');
    expect(await managerState(company.manager.profileId)).toEqual({ estado_cuenta: 'activo', activado: true });
  }, 120_000);

  it('PR-22-017 · con la empresa pendiente el responsable solo entra a las rutas marcadas y no se activa; con la empresa suspendida solo lee [D-30]', async () => {
    const company = await run.factory.certifiedCompany();
    await run.pool.query("update public.empresa set estado_operativo = 'pendiente', fecha_certificacion = null where id_empresa = $1", [company.companyId]);
    await run.pool.query("update public.responsable_empresa set estado_cuenta = 'invitado', fecha_activacion = null where id_responsable = $1", [company.manager.profileId]);
    const { accessToken } = await run.factory.session(company.manager);
    const auth = `Bearer ${accessToken}`;

    const blocked = await request(app).get('/api/v1/empresa-prueba').set('Authorization', auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.codigo).toBe('empresa_no_certificada');
    expect((await request(app).get('/api/v1/verificacion-prueba').set('Authorization', auth)).status).toBe(200);
    expect(await managerState(company.manager.profileId)).toEqual({ estado_cuenta: 'invitado', activado: false });

    await run.pool.query("update public.empresa set estado_operativo = 'suspendida' where id_empresa = $1", [company.companyId]);
    await run.pool.query("update public.responsable_empresa set estado_cuenta = 'activo', fecha_activacion = now() where id_responsable = $1", [company.manager.profileId]);
    expect((await request(app).get('/api/v1/empresa-prueba').set('Authorization', auth)).status).toBe(200);
    const write = await request(app).post('/api/v1/empresa-prueba').set('Authorization', auth);
    expect(write.status).toBe(403);
    expect(write.body.error.codigo).toBe('empresa_suspendida');
  }, 120_000);

  it('PR-22-018 · el personal sin verificar recibe 403 personal_no_verificado [RN-04, CP2.2]', async () => {
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const { accessToken } = await run.factory.session(staff);
    expect((await request(app).get('/api/v1/personal-prueba').set('Authorization', `Bearer ${accessToken}`)).status).toBe(200);

    await run.pool.query("update public.personal set estado_verificacion = 'pendiente' where id_personal = $1", [staff.profileId]);
    const res = await request(app).get('/api/v1/personal-prueba').set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.codigo).toBe('personal_no_verificado');
  }, 120_000);

  it('PR-22-019 · un administrador entra a /admin solo con sesión aal2 real y solo a las capacidades de su nivel [S4, S2, D-34, §6.4]', async () => {
    const admin = await run.factory.admin('finanzas');
    const aal2 = (await run.factory.session(admin)).accessToken; // enrola TOTP y eleva la sesión
    const aal1 = (await signIn({ supabaseUrl: run.config.supabase.url, anonKey: run.config.supabase.llaveAnonima }, admin.email, admin.password)).accessToken;

    expect((await request(app).get('/api/v1/admin/pagos-prueba').set('Authorization', `Bearer ${aal2}`)).status).toBe(200);
    const weak = await request(app).get('/api/v1/admin/pagos-prueba').set('Authorization', `Bearer ${aal1}`);
    expect(weak.status).toBe(403);
    expect(weak.body.error.codigo).toBe('aal2_requerido');
    const otherLevel = await request(app).get('/api/v1/admin/bitacora-prueba').set('Authorization', `Bearer ${aal2}`);
    expect(otherLevel.status).toBe(403);
    expect(otherLevel.body.error.codigo).toBe('prohibido');
  }, 120_000);
});
