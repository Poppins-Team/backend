import express, { Router, type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AuthenticationResult } from '../../src/application/identity/contract.js';
import { createAuthorize } from '../../src/application/identity/authorize.js';
import type { CasosDeUso } from '../../src/application/use-cases.js';
import { correlacion } from '../../src/interfaces/http/middlewares/correlation.js';
import { manejadorErrores } from '../../src/interfaces/http/middlewares/error-handler.js';
import { getActor, getAuthentication } from '../../src/interfaces/http/request-context.js';
import { mountRoutes } from '../../src/interfaces/http/routes/mount.js';
import { route } from '../../src/interfaces/http/routes/route.js';
import { NoAutenticado } from '../../src/shared/errors.js';
import { loggerNulo } from '../../src/shared/log.js';
import { crearAppPrueba } from '../support/http/test-app.js';

/** Middleware de autenticación y sesión activa con casos de uso falsos (sin red). */
const HOUSEHOLD = 'aaa.hogar.ccc';
const UNREGISTERED = 'aaa.google.ccc';
const REVOKED = 'aaa.revocado.ccc';

const results = new Map<string, AuthenticationResult>([
  [HOUSEHOLD, { kind: 'actor', actor: { authId: 'auth-1', role: 'hogar', profileId: 'perfil-1', aal: 'aal1', accountStatus: 'active' } }],
  [REVOKED, { kind: 'actor', actor: { authId: 'auth-2', role: 'hogar', profileId: 'perfil-2', aal: 'aal1', accountStatus: 'active' } }],
  [UNREGISTERED, { kind: 'unregistered', authId: 'auth-3', aal: 'aal1' }],
]);

function buildApp(): { app: Express; sessionChecks: string[] } {
  const sessionChecks: string[] = [];
  const identity: CasosDeUso['identity'] = {
    authenticate: async (token) => {
      const r = results.get(token);
      if (!r) throw new NoAutenticado('Token inválido o vencido', 'token_invalido');
      return r;
    },
    authorize: createAuthorize({ managerActivation: { activateInvited: async () => true } }),
    checkActiveSession: async (token) => {
      sessionChecks.push(token);
      if (token === REVOKED) throw new NoAutenticado('La sesión ya no es válida', 'sesion_revocada');
    },
  };
  const router = Router();
  mountRoutes(router, [
    route({ method: 'get', path: '/privada', roles: ['hogar', 'responsable', 'personal', 'administrador'], handler: (_req, res) => { res.json({ actor: getActor(res) }); } }),
    route({ method: 'get', path: '/completar', roles: ['unregistered'], handler: (_req, res) => { res.json(getAuthentication(res)); } }),
    route({ method: 'post', path: '/sensible', roles: ['hogar'], sensitive: true, handler: (_req, res) => { res.json({ ok: true }); } }),
  ], identity);
  const app = express();
  app.use(correlacion());
  app.use(express.json());
  app.use('/api/v1', router);
  app.use(manejadorErrores(loggerNulo));
  return { app, sessionChecks };
}

describe('autenticación HTTP', () => {
  it('PR-21-018 · sin Authorization, con otro esquema o con un token mal formado → 401 uniforme con WWW-Authenticate: Bearer [S1, RS-01]', async () => {
    const { app } = buildApp();
    const headers: (string | undefined)[] = [undefined, 'Basic abc', 'bearer aaa.bbb.ccc', 'Bearer abc', 'Bearer aaa.bbb.ccc extra', 'Bearer  aaa.bbb.ccc'];
    for (const h of headers) {
      const req = request(app).get('/api/v1/privada');
      const res = await (h === undefined ? req : req.set('Authorization', h));
      expect(res.status, String(h)).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect(res.body).toEqual({ error: { codigo: 'no_autenticado', mensaje: 'Se requiere autenticación', referencia: expect.any(String) } });
    }
  });

  it('PR-21-019 · un token que el caso de uso rechaza da 401 con su código; uno válido entrega el contexto del actor al handler [CP2.1, RS-01]', async () => {
    const { app } = buildApp();
    const rejected = await request(app).get('/api/v1/privada').set('Authorization', 'Bearer aaa.desconocido.ccc');
    expect(rejected.status).toBe(401);
    expect(rejected.headers['www-authenticate']).toBe('Bearer');
    expect(rejected.body.error.codigo).toBe('token_invalido');

    const ok = await request(app).get('/api/v1/privada').set('Authorization', `Bearer ${HOUSEHOLD}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ actor: { authId: 'auth-1', role: 'hogar', profileId: 'perfil-1', aal: 'aal1', accountStatus: 'active' } });
  });

  it('PR-21-020 · un token sin rol: 403 registro_incompleto en una ruta normal y pasa en una ruta unregistered [D-33]', async () => {
    const { app } = buildApp();
    const blocked = await request(app).get('/api/v1/privada').set('Authorization', `Bearer ${UNREGISTERED}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.codigo).toBe('registro_incompleto');

    const allowed = await request(app).get('/api/v1/completar').set('Authorization', `Bearer ${UNREGISTERED}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ kind: 'unregistered', authId: 'auth-3', aal: 'aal1' });
  });

  it('PR-21-021 · una ruta sensible consulta la sesión real: revocada → 401 sesion_revocada; una no sensible no la consulta [RS-04, S18]', async () => {
    const { app, sessionChecks } = buildApp();
    await request(app).get('/api/v1/privada').set('Authorization', `Bearer ${HOUSEHOLD}`).expect(200);
    expect(sessionChecks).toEqual([]);

    await request(app).post('/api/v1/sensible').set('Authorization', `Bearer ${HOUSEHOLD}`).expect(200);
    const revoked = await request(app).post('/api/v1/sensible').set('Authorization', `Bearer ${REVOKED}`);
    expect(revoked.status).toBe(401);
    expect(revoked.headers['www-authenticate']).toBe('Bearer');
    expect(revoked.body.error.codigo).toBe('sesion_revocada');
    expect(sessionChecks).toEqual([HOUSEHOLD, REVOKED]);
  });

  it('PR-21-022 · las rutas de salud siguen respondiendo sin token [CP1.2]', async () => {
    const { app } = crearAppPrueba();
    const res = await request(app).get('/api/v1/salud');
    expect(res.status).toBe(200);
  });
});
