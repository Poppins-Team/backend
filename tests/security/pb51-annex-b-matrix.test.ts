import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AdminLevel } from '../../src/domain/identity/roles.js';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import type { RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import {
  ADMIN_AAL1, BATTERY_ACTORS, buildBatteryApp, concretePath, fakeCases, sampleBody, sampleHeaders, sampleQuery,
} from '../support/security/access-battery.js';

/**
 * PB-51 (BACKEND-3 G9, Anexo B): matriz completa. Cada ruta nueva de la orden se llama con los cuatro niveles de
 * administrador (aal2), con los tres roles que no son administrador y con un superadmin en aal1. Solo los niveles del
 * Anexo B reciben 2xx; los demás, 403.
 *
 * Los niveles esperados están escritos aquí a mano, sacados del Anexo B de la orden (y de las lecturas de la
 * ORDEN-CC-BACKEND-2), no de `ADMIN_CAPABILITIES`: si alguien cambia una capacidad en el código, esta prueba falla.
 * Para que el 2xx dependa solo de la autorización, el controlador de cada ruta se cambia por uno que responde 200 y se
 * quitan sus middlewares previos (límite de uso y subida); la cadena real (autenticación, autorización, sesión activa
 * y motivo) es la del router.
 */
const S: AdminLevel = 'superadmin';
const O: AdminLevel = 'operaciones';
const P: AdminLevel = 'soporte';
const F: AdminLevel = 'finanzas';
const SECTORS = [S, O]; // manage_sectors (también la lectura, decisión 7)
const WRITE = [S, O]; // manage_households, manage_companies, manage_staff, manage_bookings
const VIEW_ACCOUNTS = [S, O, P];
const VIEW_COMPANIES = [S, O, P, F];
const VIEW_BOOKINGS = [S, O, P, F];
const SUPPORT = [S, O, P]; // support_operations y send_notifications
const ADJUSTMENTS = [S, F]; // finance_adjustments
const FINANCE = [S, F]; // finance_operations

const ANNEX_B: Readonly<Record<string, readonly AdminLevel[]>> = {
  // G2: /admin/sectores* (manage_sectors).
  'get /admin/sectores': SECTORS,
  'get /admin/sectores/:id': SECTORS,
  'post /admin/sectores': SECTORS,
  'patch /admin/sectores/:id': SECTORS,
  'delete /admin/sectores/:id': SECTORS,
  // G3: /admin/cuentas/hogar* (manage_households); sus lecturas, view_accounts.
  'post /admin/cuentas/hogar': WRITE,
  'patch /admin/cuentas/hogar/:id': WRITE,
  'get /admin/cuentas/hogar/:id/direcciones': VIEW_ACCOUNTS,
  'post /admin/cuentas/hogar/:id/direcciones': WRITE,
  'patch /admin/cuentas/hogar/:id/direcciones/:idDireccion': WRITE,
  'delete /admin/cuentas/hogar/:id/direcciones/:idDireccion': WRITE,
  'get /admin/cuentas/hogar/:id/telefonos': VIEW_ACCOUNTS,
  'post /admin/cuentas/hogar/:id/telefonos': WRITE,
  'patch /admin/cuentas/hogar/:id/telefonos/:idTelefono': WRITE,
  'delete /admin/cuentas/hogar/:id/telefonos/:idTelefono': WRITE,
  'get /admin/cuentas/hogar/:id/metodos-pago': VIEW_ACCOUNTS,
  'delete /admin/cuentas/hogar/:id/metodos-pago/:idMetodoPago': WRITE,
  // G4: empresas (manage_companies); sus lecturas, view_companies.
  'post /admin/empresas': WRITE,
  'patch /admin/empresas/:id': WRITE,
  'put /admin/empresas/:id/logo': WRITE,
  'post /admin/empresas/:id/verificacion/documentos': WRITE,
  'get /admin/empresas/:id/zonas': VIEW_COMPANIES,
  'post /admin/empresas/:id/zonas': WRITE,
  'patch /admin/empresas/:id/zonas/:idZona': WRITE,
  'delete /admin/empresas/:id/zonas/:idZona': WRITE,
  'get /admin/empresas/:id/servicios': VIEW_COMPANIES,
  'put /admin/empresas/:id/servicios/:idCategoria': WRITE,
  'delete /admin/empresas/:id/servicios/:idCategoria': WRITE,
  'get /admin/empresas/:id/servicios-adicionales': VIEW_COMPANIES,
  'put /admin/empresas/:id/servicios-adicionales/:idServicioAdicional': WRITE,
  'delete /admin/empresas/:id/servicios-adicionales/:idServicioAdicional': WRITE,
  'get /admin/empresas/:id/cupos': VIEW_COMPANIES,
  'post /admin/empresas/:id/cupos': WRITE,
  'patch /admin/empresas/:id/cupos/:idCupo': WRITE,
  'delete /admin/empresas/:id/cupos/:idCupo': WRITE,
  'get /admin/empresas/:id/responsables': VIEW_COMPANIES,
  'post /admin/empresas/:id/responsables': WRITE,
  'patch /admin/responsables/:id': WRITE,
  // G5: personal (manage_staff); sus lecturas, view_accounts (adenda de G8).
  'get /admin/empresas/:id/personal': VIEW_ACCOUNTS,
  'post /admin/empresas/:id/personal': WRITE,
  'get /admin/personal/:id': VIEW_ACCOUNTS,
  'patch /admin/personal/:id': WRITE,
  'put /admin/personal/:id/foto': WRITE,
  'post /admin/personal/:id/documentos': WRITE,
  // G6: reservas (manage_bookings); la lectura nueva, view_bookings.
  'post /admin/reservas': WRITE,
  'patch /admin/reservas/:id': WRITE,
  'get /admin/reservas/:id/personal-sugerido': VIEW_BOOKINGS,
  'post /admin/reservas/:id/asignar': WRITE,
  'post /admin/reservas/:id/reasignar': WRITE,
  'post /admin/reservas/:id/reprogramar': WRITE,
  'post /admin/reservas/:id/resolver-revision': WRITE,
  'post /admin/reservas/:id/cancelar': WRITE,
  // G7: tickets, incidencias y moderación (support_operations); avisos (send_notifications).
  'post /admin/tickets': SUPPORT,
  'post /admin/tickets/:id/reabrir': SUPPORT,
  'patch /admin/tickets/:id': SUPPORT,
  'post /admin/incidencias': SUPPORT,
  'post /admin/resenas/:id/moderar': SUPPORT,
  'post /admin/notificaciones': SUPPORT,
  // G8: /admin/ajustes* (finance_adjustments).
  'get /admin/ajustes': ADJUSTMENTS,
  'post /admin/ajustes': ADJUSTMENTS,
  'post /admin/ajustes/:id/anular': ADJUSTMENTS,
  // BE-017: reintentar un reembolso agotado (finance_operations).
  'post /admin/reembolsos/:id/reintentar': FINANCE,
};

/** Rutas que esta orden agregó o pasó a `adminWrite`: deben estar todas en la tabla, y nada más. */
const BACKEND3_PATTERNS: readonly RegExp[] = [
  /^\/admin\/sectores(\/|$)/,
  /^\/admin\/cuentas\/hogar(\/|$)/,
  /^\/admin\/empresas\/:id\/(logo|verificacion|zonas|servicios|servicios-adicionales|cupos|responsables|personal)(\/|$)/,
  /^\/admin\/responsables\//,
  /^\/admin\/personal\//,
  /^\/admin\/ajustes(\/|$)/,
];
const BACKEND3_EXACT = new Set([
  'post /admin/empresas', 'patch /admin/empresas/:id',
  'post /admin/reservas', 'patch /admin/reservas/:id', 'get /admin/reservas/:id/personal-sugerido', 'post /admin/reservas/:id/asignar',
  'post /admin/reservas/:id/reasignar', 'post /admin/reservas/:id/reprogramar', 'post /admin/reservas/:id/resolver-revision',
  'post /admin/reservas/:id/cancelar',
  'post /admin/tickets', 'post /admin/tickets/:id/reabrir', 'patch /admin/tickets/:id', 'post /admin/incidencias', 'post /admin/resenas/:id/moderar',
  'post /admin/notificaciones',
  'post /admin/reembolsos/:id/reintentar',
]);

const cases = fakeCases();
const real = v1Routes(cases);
const key = (r: Pick<RouteDefinition, 'method' | 'path'>) => `${r.method} ${r.path}`;
const ok: RouteDefinition['handler'] = (_req, res) => { res.status(200).json({ ok: true }); };
const probed = real.filter((r) => key(r) in ANNEX_B).map((r): RouteDefinition => ({ ...r, before: [], handler: ok }));
const app = buildBatteryApp(probed, cases);

const MOTIVO = 'Matriz de autorización PB-51';
function call(r: RouteDefinition, token: string) {
  const body = r.method === 'get' ? undefined : { ...(sampleBody(r) ?? {}), ...(r.reason ? { motivo: MOTIVO } : {}) };
  const t = request(app)[r.method](`/api/v1${concretePath(r.path)}`).query(sampleQuery(r));
  for (const [name, value] of Object.entries(sampleHeaders(r))) t.set(name, value);
  t.set('Authorization', `Bearer ${token}`);
  return body === undefined ? t : t.send(body);
}
const actor = (name: string) => BATTERY_ACTORS.find((a) => a.name === name)!;

describe('PB-51 · matriz del Anexo B', () => {
  it('PR-113-014 · PB-51 · la tabla cubre exactamente las rutas nuevas de la orden y cada una existe en el router [BACKEND-3 PB-51]', () => {
    const fromCode = real.filter((r) => BACKEND3_EXACT.has(key(r)) || BACKEND3_PATTERNS.some((p) => p.test(r.path))).map(key).sort();
    expect(fromCode).toEqual(Object.keys(ANNEX_B).sort());
    expect(probed).toHaveLength(Object.keys(ANNEX_B).length);
    for (const r of probed) {
      expect(r.aal2, `${key(r)} sin aal2`).toBe(true);
      expect(r.roles, key(r)).toEqual(['administrador']);
      if (r.method !== 'get') expect(r.reason, `${key(r)} sin motivo`).toBe(true);
    }
  });

  it('PR-113-015 · PB-51 · con los cuatro niveles: solo los del Anexo B reciben 2xx; los demás, 403 [Anexo B, §3.4]', async () => {
    const failures: string[] = [];
    for (const r of probed) {
      const allowed = ANNEX_B[key(r)]!;
      for (const level of [S, O, P, F]) {
        const res = await call(r, actor(`administrador-${level}`).token);
        const expected = allowed.includes(level) ? '2xx' : '403';
        const got = res.status >= 200 && res.status < 300 ? '2xx' : String(res.status);
        if (got !== expected) failures.push(`${level} ${key(r)}: esperaba ${expected}, recibió ${res.status} ${JSON.stringify(res.body)}`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('PR-113-016 · PB-51 · hogar, responsable y personal reciben 403 en todas; un superadmin sin aal2 también [RS-06, D-34]', async () => {
    const failures: string[] = [];
    for (const r of probed) {
      for (const a of [actor('hogar'), actor('responsable'), actor('personal'), ADMIN_AAL1]) {
        const res = await call(r, a.token);
        if (res.status !== 403) failures.push(`${a.name} ${key(r)}: ${res.status}`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
});
