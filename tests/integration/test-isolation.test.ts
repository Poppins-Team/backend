import express from 'express';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DUENOS_TABLAS } from '../../src/composition/table-owners.js';
import { crearClienteServicio } from '../../src/infrastructure/adapters/supabase/client.js';
import type { CleanupReport } from '../support/cleanup.js';
import {
  BOOKING_STATES, type TestAdmin, type TestBooking, type TestCompany, type TestHousehold, type TestSlot, type TestStaff,
} from '../support/factories.js';
import { authenticatedClient } from '../support/http/authenticated-client.js';
import { CLEANUP_ORDER } from '../support/run-registry.js';
import { startTestRun, type TestRunContext } from '../support/test-run-context.js';

/**
 * Corrida de humo del andamiaje de pruebas contra el proyecto real (CP1.5, métrica S21). Crea con las fábricas una
 * entidad de cada tipo, abre sesiones reales, limpia y comprueba que no queda nada de la corrida y que ninguna fila
 * ajena cambió (huella de cada tabla antes y después).
 */
const PUBLIC_TABLES = Object.keys(DUENOS_TABLAS).filter((t) => !t.startsWith('interno.')).sort();
const ADMIN_LEVELS = ['operaciones', 'soporte', 'finanzas'] as const;

type Fingerprint = Record<string, { rows: number; hash: string }>;

let run: TestRunContext;
let before: Fingerprint;
let authUsersBefore: number;
let cleanup: CleanupReport | undefined;

let household: TestHousehold;
let company: TestCompany;
let staff: TestStaff;
let slot: TestSlot;
const admins: TestAdmin[] = [];
const bookings: TestBooking[] = [];

/** Cantidad de filas y md5 de todas ellas, por tabla. Los nombres salen de la lista fija del mapa de dueños. */
async function fingerprint(pool: pg.Pool): Promise<Fingerprint> {
  const result: Fingerprint = {};
  for (const table of PUBLIC_TABLES) {
    const r = await pool.query<{ rows: number; hash: string }>(
      `select count(*)::int as rows, md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as hash
         from public.${table} t`);
    result[table] = r.rows[0] ?? { rows: -1, hash: '' };
  }
  return result;
}

/** Credenciales de Auth: total y las marcadas con esta corrida. */
async function authUsers(): Promise<{ total: number; ofRun: number }> {
  const admin = crearClienteServicio({ url: run.config.supabase.url, llaveServiceRole: run.config.supabase.llaveServiceRole }).auth.admin;
  let total = 0;
  let ofRun = 0;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers: ${error.code ?? error.message}`);
    total += data.users.length;
    ofRun += data.users.filter((u) => u.app_metadata?.prueba === run.runId).length;
    if (data.users.length < 1000) break;
  }
  return { total, ofRun };
}

beforeAll(async () => {
  run = await startTestRun();
  before = await fingerprint(run.pool);
  authUsersBefore = (await authUsers()).total;
}, 60_000);

afterAll(async () => {
  // Red de seguridad: si una prueba falló antes de limpiar, se limpia aquí igual.
  if (!cleanup) await run?.finish();
}, 120_000);

describe('andamiaje de pruebas contra el proyecto real', () => {
  it('PR-15-019 · las fábricas crean hogar, empresa certificada con responsable activo, personal verificado y un administrador por nivel con sesión aal2 por TOTP [§8.1, D-34]', async () => {
    household = await run.factory.household();
    company = await run.factory.certifiedCompany();
    staff = await run.factory.verifiedStaff(company);
    for (const level of ADMIN_LEVELS) admins.push(await run.factory.admin(level));

    const verify = async (account: { role: string; profileId: string }, token: string) => {
      const v = await run.adapters.verificadorToken.verificar(token);
      expect(v.appMetadata).toEqual({ rol: account.role, id_perfil: account.profileId, prueba: run.runId });
      return v;
    };
    for (const account of [household, company.manager, staff]) {
      const s = await run.factory.session(account);
      expect((await verify(account, s.accessToken)).aal).toBe('aal1');
    }
    for (const admin of admins) {
      const s = await run.factory.session(admin);
      expect(s.aal).toBe('aal2');
      expect((await verify(admin, s.accessToken)).aal).toBe('aal2');
    }

    const states = await run.pool.query<{ e: string; r: string; p: string }>(
      `select e.estado_operativo as e, r.estado_cuenta as r, p.estado_verificacion as p
         from public.empresa e
         join public.responsable_empresa r on r.id_empresa = e.id_empresa
         join public.zona_empresa z on z.id_empresa = e.id_empresa
         join public.personal p on p.id_zona_empresa = z.id_zona_empresa
        where e.id_empresa = $1`, [company.companyId]);
    expect(states.rows).toEqual([{ e: 'certificada', r: 'activo', p: 'verificado' }]);
    const names = await run.pool.query<{ nombre_comercial: string }>(
      'select nombre_comercial from public.empresa where id_empresa = $1', [company.companyId]);
    expect(names.rows[0]?.nombre_comercial.startsWith(`[PRUEBA ${run.runId}]`)).toBe(true);
  }, 120_000);

  it('PR-15-020 · las fábricas crean un cupo y una reserva en cada estado respetando las reglas de la base [RN-04, RN-05, RN-10]', async () => {
    slot = await run.factory.slot(company, { capacity: BOOKING_STATES.length });
    for (const state of BOOKING_STATES) {
      bookings.push(await run.factory.booking(state, { household, company, staff, slot }));
    }
    const r = await run.pool.query<{ estado_reserva: string; pagado: boolean; con_personal: boolean }>(
      `select r.estado_reserva, exists (select 1 from public.pago p where p.id_reserva = r.id_reserva and p.estado = 'aprobado') as pagado,
              r.id_personal is not null as con_personal
         from public.reserva r where r.id_reserva = any($1::uuid[])`, [bookings.map((b) => b.bookingId)]);
    const byState = Object.fromEntries(r.rows.map((x) => [x.estado_reserva, x]));
    expect(Object.keys(byState).sort()).toEqual([...BOOKING_STATES].sort());
    for (const s of ['confirmada', 'en_camino', 'en_ejecucion', 'completada']) expect(byState[s]?.pagado).toBe(true);
    for (const s of ['agendada', 'cancelada']) expect(byState[s]?.pagado).toBe(false);
    for (const s of ['en_camino', 'en_ejecucion', 'completada']) expect(byState[s]?.con_personal).toBe(true);

    const occupied = await run.pool.query<{ cupos_ocupados: number }>('select cupos_ocupados from public.cupo where id_cupo = $1', [slot.slotId]);
    expect(occupied.rows[0]?.cupos_ocupados).toBe(BOOKING_STATES.length - 1);
  }, 120_000);

  it('PR-15-021 · el cliente HTTP autenticado envía el token del rol y la API lo verifica con el JWKS real [§8, RS-01]', async () => {
    const app = express();
    app.get('/whoami', async (req, res) => {
      const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
      const v = await run.adapters.verificadorToken.verificar(token);
      res.json({ role: v.appMetadata.rol, aal: v.aal });
    });
    const asHousehold = authenticatedClient(app, 'hogar', (await run.factory.session(household)).accessToken);
    const admin = admins[0];
    if (!admin) throw new Error('sin administrador');
    const asAdmin = authenticatedClient(app, 'administrador', (await run.factory.session(admin)).accessToken);

    expect((await asHousehold.get('/whoami')).body).toEqual({ role: 'hogar', aal: 'aal1' });
    expect((await asAdmin.get('/whoami')).body).toEqual({ role: 'administrador', aal: 'aal2' });
  }, 60_000);

  it('PR-15-022 · tras la limpieza quedan 0 filas y 0 credenciales de la corrida y ninguna fila ajena cambió (huella por tabla) [S21, §8.1]', async () => {
    const tables = [...CLEANUP_ORDER, ['public.administrador', 'id_administrador'] as const];
    const registered = tables.map(([t, pk]) => ({ t, pk, ids: [...run.registry.rows(t)] })).filter((x) => x.ids.length > 0);
    expect(registered.length).toBeGreaterThan(0);

    cleanup = await run.finish();
    expect(cleanup.anonymizedAdmins).toBe(0);

    // Reabrir un pool solo para las comprobaciones (finish lo cerró).
    const check = await startTestRun();
    try {
      for (const { t, pk, ids } of registered) {
        const r = await check.pool.query<{ n: number }>(`select count(*)::int as n from ${t} where ${pk} = any($1::uuid[])`, [ids]);
        expect(r.rows[0]?.n, t).toBe(0);
      }
      expect(await fingerprint(check.pool)).toEqual(before);
      const users = await authUsers();
      expect(users.ofRun).toBe(0);
      expect(users.total).toBe(authUsersBefore);
    } finally {
      await check.pool.end();
    }
  }, 120_000);
});
