import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAuthenticate } from '../../src/application/identity/authenticate.js';
import type { UseCases } from '../../src/application/use-cases.js';
import type { ActorProfileRecord } from '../../src/domain/identity/repositories/actor-profiles.js';
import type { VerifiedToken } from '../../src/domain/identity/ports.js';
import { ADMIN_LEVELS, type Role } from '../../src/domain/identity/roles.js';
import { DOCUMENTED_ROUTES } from '../../src/interfaces/http/openapi/document.js';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import type { RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import { Unauthenticated } from '../../src/shared/errors.js';
import {
  buildBatteryApp, concretePath, fakeCases, levelsAllowed, sampleBody, sampleHeaders, sampleQuery,
} from '../support/security/access-battery.js';

/**
 * Batería final de autorización (CP8.1): S1–S4 sobre todas las rutas de /api/v1 con la autenticación REAL
 * (`createAuthenticate`) sobre un verificador de tokens y unos perfiles falsos. Además de los 4 roles y los 4 niveles
 * de PR-22-011…015, cubre la credencial sin rol (D-33), la cuenta suspendida de cada rol, el administrador
 * suspendido en Auth (DEF-81-01) y los tokens cuyo perfil no cuadra.
 */

const COMPANY = randomUUID();
type Identity = { token: string; role?: Role; profile?: ActorProfileRecord; aal?: 'aal1' | 'aal2'; metadata?: Record<string, unknown> };

const tokens = new Map<string, VerifiedToken>();
const profiles = new Map<string, { role: Role; record: ActorProfileRecord }>();
/** Tokens válidos por firma cuya sesión Auth ya no está activa (ban o contraseña cambiada). */
const revoked = new Set<string>();

function identity(name: string, role: Role, record: Partial<ActorProfileRecord> = {}, aal: 'aal1' | 'aal2' = 'aal1'): Identity {
  const authId = randomUUID();
  const profile: ActorProfileRecord = { profileId: randomUUID(), authId, accountStatus: 'active', ...record };
  const token = `aaa.${name}.zzz`;
  tokens.set(token, { idAuth: authId, aal, appMetadata: { rol: role, id_perfil: profile.profileId }, sessionId: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) });
  profiles.set(profile.profileId, { role, record: profile });
  return { token, role, profile, aal };
}
function rawToken(name: string, metadata: Record<string, unknown>, authId = randomUUID()): string {
  const token = `aaa.${name}.zzz`;
  tokens.set(token, { idAuth: authId, aal: 'aal1', appMetadata: metadata as VerifiedToken['appMetadata'], sessionId: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) });
  return token;
}

const company = { companyId: COMPANY, companyStatus: 'certified' as const };
const ACTIVE = [
  identity('hogar', 'hogar'),
  identity('responsable', 'responsable', company),
  identity('personal', 'personal', { ...company, verificationStatus: 'verified' }),
  ...ADMIN_LEVELS.map((level) => identity(`admin-${level}`, 'administrador', { level }, 'aal2')),
];
const SUSPENDED = [
  identity('hogar-suspendido', 'hogar', { accountStatus: 'suspended' }),
  identity('responsable-suspendido', 'responsable', { ...company, accountStatus: 'suspended' }),
  identity('personal-suspendido', 'personal', { ...company, verificationStatus: 'verified', accountStatus: 'suspended' }),
];
const BANNED_ADMINS = ADMIN_LEVELS.map((level) => {
  const id = identity(`admin-${level}-baneado`, 'administrador', { level }, 'aal2');
  revoked.add(id.token);
  return id;
});
const UNREGISTERED = rawToken('sin-rol', {});
const otherAuth = ACTIVE[0]!;
const MISMATCHED = [
  rawToken('perfil-inexistente', { rol: 'hogar', id_perfil: randomUUID() }),
  rawToken('perfil-de-otra-credencial', { rol: 'hogar', id_perfil: otherAuth.profile!.profileId }),
  rawToken('rol-desconocido', { rol: 'superusuario', id_perfil: randomUUID() }),
  rawToken('rol-sin-perfil', { rol: 'hogar' }),
  rawToken('perfil-mal-formado', { rol: 'hogar', id_perfil: 'no-es-uuid' }),
];

function batteryCases(): UseCases {
  const base = fakeCases();
  return {
    ...base,
    identity: {
      ...base.identity,
      authenticate: createAuthenticate({
        tokenVerifier: {
          verify: async (t) => {
            const v = tokens.get(t);
            if (!v) throw new Unauthenticated('Token inválido o vencido', 'invalid_token');
            return v;
          },
        },
        profiles: {
          find: async (role, id) => {
            const p = profiles.get(id);
            return p && p.role === role ? p.record : null;
          },
        },
      }),
      checkActiveSession: async (t) => {
        if (revoked.has(t)) throw new Unauthenticated('La sesión ya no es válida', 'session_revoked');
      },
    },
  };
}

/** Rutas y app nuevas por prueba: cada `v1Routes` crea sus propios contadores de límite de uso. */
function battery() {
  const cases = batteryCases();
  const routes: RouteDefinition[] = v1Routes(cases);
  const app = buildBatteryApp(routes, cases);
  const call = (r: RouteDefinition, token?: string, body: object | null = sampleBody(r), path = concretePath(r.path)) => {
    const t = request(app)[r.method](`/api/v1${path}`).query(sampleQuery(r)).send(body ?? undefined);
    for (const [name, value] of Object.entries(sampleHeaders(r))) t.set(name, value);
    return token ? t.set('Authorization', `Bearer ${token}`) : t;
  };
  return { routes, protectedRoutes: routes.filter((r) => !r.roles.includes('anonymous')), call };
}
const label = (r: RouteDefinition) => `${r.method.toUpperCase()} ${r.path}`;
/** Rutas multipart (subidas): su cuerpo no es JSON; sus campos de texto los cubren PR-24-010 y PR-42-004. */
const isMultipart = (r: RouteDefinition) => {
  const doc = DOCUMENTED_ROUTES.find((d) => d.method === r.method && d.path === r.path.replace(/:([A-Za-z_]+)/g, '{$1}'));
  return Boolean(doc?.files ?? doc?.multiFiles ?? doc?.texts);
};
const DENIAL_CODES = ['forbidden', 'aal2_required', 'registration_incomplete', 'account_suspended', 'account_inactive', 'session_revoked', 'invalid_token', 'unauthenticated'];

describe('batería final de autorización (CP8.1)', () => {
  it('PR-81-003 · una credencial sin rol recibe 403 registro_incompleto en toda ruta salvo las que la admiten, donde sí pasa [S2, D-33, RS-06]', async () => {
    const { protectedRoutes, call } = battery();
    const forUnregistered = protectedRoutes.filter((r) => r.roles.includes('unregistered'));
    expect(forUnregistered.length).toBeGreaterThan(0);
    for (const r of protectedRoutes) {
      const res = await call(r, UNREGISTERED);
      if (r.roles.includes('unregistered')) {
        expect([401, 403], label(r)).not.toContain(res.status);
      } else {
        expect(res.status, label(r)).toBe(403);
        expect(res.body.error.codigo, label(r)).toBe('registration_incomplete');
      }
    }
  });

  it('PR-81-004 · la cuenta suspendida de hogar, responsable y personal recibe 403 cuenta_suspendida en toda ruta protegida, también en las de su rol [S18, S2, RS-04]', async () => {
    const { protectedRoutes, call } = battery();
    for (const s of SUSPENDED) {
      for (const r of protectedRoutes) {
        const res = await call(r, s.token);
        expect(res.status, `${s.token} → ${label(r)}`).toBe(403);
        expect(res.body.error.codigo).toBe('account_suspended');
      }
    }
  });

  it('PR-81-005 · un administrador suspendido en Auth, con su token aún firmado y vigente, recibe 401 sesion_revocada en todo /admin/* de su nivel [S18, RS-04, DEF-81-01]', async () => {
    const { protectedRoutes, call } = battery();
    const adminRoutes = protectedRoutes.filter((r) => r.path.startsWith('/admin'));
    expect(adminRoutes.length).toBeGreaterThan(30);
    for (const r of adminRoutes) expect(r.sensitive, label(r)).toBe(true);
    for (const a of BANNED_ADMINS) {
      for (const r of adminRoutes.filter((x) => levelsAllowed(x).includes(a.profile!.level!))) {
        const res = await call(r, a.token);
        expect(res.status, `${a.token} → ${label(r)}`).toBe(401);
        expect(res.body.error.codigo).toBe('session_revoked');
      }
    }
  });

  it('PR-81-006 · un token firmado cuyo perfil no existe, es de otra credencial, tiene un rol desconocido o le falta el perfil recibe 401 en toda ruta protegida [S1, RS-01]', async () => {
    const { protectedRoutes, call } = battery();
    for (const t of MISMATCHED) {
      for (const r of protectedRoutes) expect((await call(r, t)).status, `${t} → ${label(r)}`).toBe(401);
    }
  });

  it('PR-81-007 · con la autenticación real, cada rol y nivel activo pasa la autorización en todas sus rutas declaradas (la batería no niega todo) [S2, RS-06]', async () => {
    const { protectedRoutes, call } = battery();
    let checks = 0;
    for (const a of ACTIVE) {
      for (const r of protectedRoutes) {
        if (!r.roles.includes(a.role!)) continue;
        if (a.role === 'administrador' && !levelsAllowed(r).includes(a.profile!.level!)) continue;
        const res = await call(r, a.token);
        expect(res.status, `${a.token} → ${label(r)}`).not.toBe(401);
        expect(DENIAL_CODES, `${a.token} → ${label(r)} (${res.status})`).not.toContain(res.body?.error?.codigo);
        checks++;
      }
    }
    expect(checks).toBeGreaterThan(150);
  });

  it('PR-81-008 · las rutas anónimas responden sin token y no exigen autenticación [S1, RS-01]', async () => {
    const { routes, call } = battery();
    const anonymous = routes.filter((r) => r.roles.includes('anonymous'));
    expect(anonymous.length).toBeGreaterThan(0);
    for (const r of anonymous) {
      const res = await call(r);
      expect([401, 403], label(r)).not.toContain(res.status);
    }
  });

  it('PR-81-012 · en toda ruta con cuerpo JSON, un campo no previsto (estado, rol, precio_total) responde 400 antes del caso de uso [S5, RS-08]', async () => {
    const { protectedRoutes, call } = battery();
    let checked = 0;
    for (const r of protectedRoutes) {
      const body = sampleBody(r);
      if (!body || Array.isArray(body) || !['post', 'patch', 'put'].includes(r.method) || isMultipart(r)) continue;
      const actor = ACTIVE.find((a) => r.roles.includes(a.role!) && (a.role !== 'administrador' || levelsAllowed(r).includes(a.profile!.level!)));
      if (!actor) continue;
      for (const extra of [{ estado: 'completada' }, { rol: 'administrador' }, { precio_total: 1 }]) {
        // `:rol` es un enum que se valida antes que el cuerpo: se le da un valor válido.
        const res = await call(r, actor.token, { ...body, ...extra }, concretePath(r.path.replace(':rol', 'hogar')));
        expect(res.status, `${label(r)} + ${Object.keys(extra)[0]}`).toBe(400);
        expect(res.body.error.codigo, label(r)).toBe('validation_error');
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('PR-81-009 · crear reservas tiene límite por IP: la petición 31 en 10 minutos recibe 429 antes de autenticar [S8, RS-12]', async () => {
    const { routes, call } = battery();
    const book = routes.find((r) => r.method === 'post' && r.path === '/hogar/reservas')!;
    for (let i = 0; i < 30; i++) expect((await call(book)).status).toBe(401);
    const limited = await call(book, ACTIVE[0]!.token);
    expect(limited.status).toBe(429);
    expect(limited.body.error.codigo).toBe('rate_limit_exceeded');
  });
});
