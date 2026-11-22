import { randomUUID } from 'node:crypto';
import express, { Router, type Express } from 'express';
import type { AuthenticationResult } from '../../../src/application/identity/contract.js';
import { createAuthorize } from '../../../src/application/identity/authorize.js';
import type { CasosDeUso } from '../../../src/application/use-cases.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { ADMIN_CAPABILITIES, levelsFor, type AdminCapability } from '../../../src/domain/identity/authorization.js';
import { ensureOwnedBy, foundOrNotFound } from '../../../src/domain/identity/ownership.js';
import { NIVELES_ADMIN, type NivelAdmin } from '../../../src/domain/identity/roles.js';
import { correlacion } from '../../../src/interfaces/http/middlewares/correlation.js';
import { manejadorErrores } from '../../../src/interfaces/http/middlewares/error-handler.js';
import { resourceId } from '../../../src/interfaces/http/params.js';
import { getActor } from '../../../src/interfaces/http/request-context.js';
import { mountRoutes } from '../../../src/interfaces/http/routes/mount.js';
import { route, type RouteDefinition } from '../../../src/interfaces/http/routes/route.js';
import { NoAutenticado } from '../../../src/shared/errors.js';
import { loggerNulo } from '../../../src/shared/log.js';
import { RUTAS_DOCUMENTADAS } from '../../../src/interfaces/http/openapi/document.js';
import { notFoundService, unusedAccountService, unusedService } from '../doubles/unused-account-service.js';

/**
 * Batería de autorización (S1–S4, CP2.2): una app con las rutas reales de /api/v1 más rutas de prueba (una por
 * rol, una por capacidad de administrador y una con `:id`), autenticación falsa por token y la autorización real.
 */

export interface BatteryActor {
  name: string;
  token: string;
  actor: ActorContext;
}

const COMPANY = '00000000-0000-4000-8000-0000000000c1';
const actorFor = (role: ActorContext['role'], extra: Partial<ActorContext> = {}): ActorContext => ({
  authId: randomUUID(), role, profileId: randomUUID(), aal: 'aal1', accountStatus: 'active', ...extra,
});

/** Un actor válido de cada rol y de cada nivel de administrador (aal2), más un superadmin en aal1. */
export const BATTERY_ACTORS: readonly BatteryActor[] = [
  { name: 'hogar', token: 'aaa.hogar.zzz', actor: actorFor('hogar') },
  { name: 'responsable', token: 'aaa.responsable.zzz', actor: actorFor('responsable', { companyId: COMPANY, companyStatus: 'certified' }) },
  { name: 'personal', token: 'aaa.personal.zzz', actor: actorFor('personal', { companyId: COMPANY, companyStatus: 'certified', verificationStatus: 'verified' }) },
  ...NIVELES_ADMIN.map((level) => ({
    name: `administrador-${level}`, token: `aaa.admin-${level}.zzz`, actor: actorFor('administrador', { level, aal: 'aal2' }),
  })),
];
export const ADMIN_AAL1: BatteryActor = {
  name: 'superadmin-aal1', token: 'aaa.superadmin-aal1.zzz', actor: actorFor('administrador', { level: 'superadmin', aal: 'aal1' }),
};

const HOUSEHOLD = BATTERY_ACTORS[0]!.actor;
/** Recursos de la ruta de propiedad: uno del hogar de la batería y uno de otro hogar. */
export const OWN_RESOURCE = randomUUID();
export const FOREIGN_RESOURCE = randomUUID();
const RESOURCES = new Map<string, { userId: string }>([
  [OWN_RESOURCE, { userId: HOUSEHOLD.profileId }],
  [FOREIGN_RESOURCE, { userId: randomUUID() }],
]);

const ok: RouteDefinition['handler'] = (_req, res) => { res.json({ ok: true }); };

export function probeRoutes(): RouteDefinition[] {
  return [
    route({ method: 'get', path: '/prueba/hogar', roles: ['hogar'], handler: ok }),
    route({ method: 'post', path: '/prueba/responsable', roles: ['responsable'], handler: ok }),
    route({ method: 'get', path: '/prueba/personal', roles: ['personal'], handler: ok }),
    route({
      method: 'get', path: '/prueba/hogar/recursos/:id', roles: ['hogar'],
      handler: (req, res) => {
        const resource = foundOrNotFound(RESOURCES.get(resourceId(req)));
        ensureOwnedBy(getActor(res), resource);
        res.json({ ok: true });
      },
    }),
    ...(Object.keys(ADMIN_CAPABILITIES) as AdminCapability[]).map((capability) => route({
      method: 'get', path: `/admin/prueba/${capability}`, roles: ['administrador'], levels: levelsFor(capability), aal2: true, handler: ok,
    })),
  ];
}

export function fakeCases(): CasosDeUso {
  const results = new Map<string, AuthenticationResult>(
    [...BATTERY_ACTORS, ADMIN_AAL1].map((a) => [a.token, { kind: 'actor', actor: a.actor }]),
  );
  return {
    salud: {
      consultar: async () => ({ estado: 'ok', componentes: {}, fecha: '2026-01-01T00:00:00.000Z' }),
      consultarPreparacion: async () => ({ estado: 'ok', componentes: {}, fecha: '2026-01-01T00:00:00.000Z' }),
    },
    identity: {
      authenticate: async (token) => {
        const r = results.get(token);
        if (!r) throw new NoAutenticado('Token inválido o vencido', 'token_invalido');
        return r;
      },
      authorize: createAuthorize({ managerActivation: { activateInvited: async () => true } }),
      checkActiveSession: async () => undefined,
      accounts: unusedAccountService(), registration: unusedService('RegistrationService'), profile: unusedService('ProfileService'),
    },
    // S3: cualquier recurso pedido por id "no existe" (lo mismo que uno ajeno).
    catalog: notFoundService(),
  };
}

export function buildBatteryApp(routes: readonly RouteDefinition[], cases: CasosDeUso): Express {
  const router = Router();
  mountRoutes(router, routes, cases.identity);
  const app = express();
  app.use(correlacion());
  app.use(express.json());
  app.use('/api/v1', router);
  app.use(manejadorErrores(loggerNulo));
  return app;
}

/** Reemplaza cada `:param` por un uuid nuevo (un recurso que no existe). */
export function concretePath(path: string): string {
  return path.replace(/:[A-Za-z_]+/g, () => randomUUID());
}

export function levelsAllowed(r: RouteDefinition): readonly NivelAdmin[] {
  return r.levels ?? NIVELES_ADMIN;
}

/**
 * Parámetros de consulta válidos para una ruta, sacados de su esquema documentado (`consulta`): a cada parámetro
 * obligatorio se le da el primer valor de prueba que el esquema acepta. Así la batería llega al caso de uso también
 * en rutas que exigen parámetros (`?categoria=…`).
 */
export function sampleQuery(r: RouteDefinition): Record<string, string> {
  const doc = RUTAS_DOCUMENTADAS.find((d) => d.metodo === r.method && d.camino === r.path.replace(/:([A-Za-z_]+)/g, '{$1}'));
  if (!doc?.consulta) return {};
  const candidates = [randomUUID(), '1', 'true', '2030-01-01T00:00:00.000Z', 'recomendado'];
  const query: Record<string, string> = {};
  for (const [name, schema] of Object.entries(doc.consulta.shape)) {
    const field = schema as { safeParse: (v: unknown) => { success: boolean } };
    if (field.safeParse(undefined).success) continue;
    const value = candidates.find((c) => field.safeParse(c).success);
    if (value !== undefined) query[name] = value;
  }
  return query;
}
