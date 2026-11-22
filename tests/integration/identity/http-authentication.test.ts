import express, { Router, type Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuthenticate } from '../../../src/application/identity/authenticate.js';
import { createAuthorize } from '../../../src/application/identity/authorize.js';
import { createCheckActiveSession } from '../../../src/application/identity/check-active-session.js';
import { ActorProfilesPg } from '../../../src/infrastructure/repositories/identity/actor-profiles.pg.js';
import { ManagerActivationPg } from '../../../src/infrastructure/repositories/identity/manager-activation.pg.js';
import { correlacion } from '../../../src/interfaces/http/middlewares/correlation.js';
import { manejadorErrores } from '../../../src/interfaces/http/middlewares/error-handler.js';
import { getActor } from '../../../src/interfaces/http/request-context.js';
import { mountRoutes } from '../../../src/interfaces/http/routes/mount.js';
import { route } from '../../../src/interfaces/http/routes/route.js';
import { loggerNulo } from '../../../src/shared/log.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * CP2.1 de punta a punta con el proyecto real: JWT emitidos por Supabase Auth, verificados con el JWKS real y
 * perfiles leídos de la base como poppins_api.
 */
let run: TestRunContext;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  const identity = {
    authenticate: createAuthenticate({ tokenVerifier: run.adapters.verificadorToken, profiles: new ActorProfilesPg(run.pool) }),
    authorize: createAuthorize({ managerActivation: new ManagerActivationPg(run.pool) }),
    checkActiveSession: createCheckActiveSession({ authAdmin: run.adapters.administradorAuth }),
  };
  const router = Router();
  mountRoutes(router, [
    route({ method: 'get', path: '/yo-prueba', roles: ['hogar', 'responsable', 'personal', 'administrador'], handler: (_req, res) => { res.json(getActor(res)); } }),
    route({ method: 'post', path: '/sensible-prueba', roles: ['hogar', 'responsable', 'personal', 'administrador'], sensitive: true, handler: (_req, res) => { res.json({ ok: true }); } }),
  ], identity);
  app = express();
  app.use(correlacion());
  app.use('/api/v1', router);
  app.use(manejadorErrores(loggerNulo));
}, 60_000);

afterAll(async () => {
  await run.finish();
}, 120_000);

describe('autenticación HTTP contra Supabase real', () => {
  it('PR-21-023 · un token real alterado da 401; uno válido entrega el contexto del actor a la ruta [S1, RS-01, CP2.1]', async () => {
    const household = await run.factory.household();
    const { accessToken } = await run.factory.session(household);

    const tampered = `${accessToken.slice(0, -6)}AAAAAA`;
    const bad = await request(app).get('/api/v1/yo-prueba').set('Authorization', `Bearer ${tampered}`);
    expect(bad.status).toBe(401);
    expect(bad.headers['www-authenticate']).toBe('Bearer');

    const ok = await request(app).get('/api/v1/yo-prueba').set('Authorization', `Bearer ${accessToken}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ authId: household.authId, role: 'hogar', profileId: household.profileId, aal: 'aal1', accountStatus: 'active' });
  }, 120_000);

  it('PR-21-024 · un token emitido antes de suspender la credencial pasa en una ruta normal pero falla en una sensible [RS-04, S18]', async () => {
    const company = await run.factory.certifiedCompany();
    const { accessToken } = await run.factory.session(company.manager);
    await request(app).post('/api/v1/sensible-prueba').set('Authorization', `Bearer ${accessToken}`).expect(200);

    await run.adapters.administradorAuth.suspender(company.manager.authId);

    // La firma del JWT sigue siendo válida hasta que vence: por eso las rutas sensibles consultan a Auth.
    await request(app).get('/api/v1/yo-prueba').set('Authorization', `Bearer ${accessToken}`).expect(200);
    const sensitive = await request(app).post('/api/v1/sensible-prueba').set('Authorization', `Bearer ${accessToken}`);
    expect(sensitive.status).toBe(401);
    expect(sensitive.body.error.codigo).toBe('sesion_revocada');
  }, 120_000);
});
