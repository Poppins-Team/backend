import fs from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigratedDb, listMigrationFiles, migrationCode } from '../../support/db/ephemeral-db.js';
import { scalar, seedBaseScenario, seedBooking } from '../../support/db/scenario.js';
import { assertNotMainProject, MainProjectGuardError } from '../../support/main-project-guard.js';
import { FINGERPRINT_SQL, migrationFiles } from '../../../scripts/prepare-local-test-db.js';

/** ORDEN-CC-BACKEND-2, checkpoint B1: pruebas fuera de "Database", registro de esquema, limpieza y demostración vigente. */
describe('B1 · salvaguarda de las pruebas contra el proyecto principal', () => {
  const ref = 'abcdefghijklmnop';

  it('PR-131-002 · PB-01 · la batería aborta si SUPABASE_URL o DATABASE_URL apuntan a "Database" [B1]', () => {
    expect(() => assertNotMainProject({
      POPPINS_MAIN_PROJECT_REF: ref, SUPABASE_URL: `https://${ref}.supabase.co`, DATABASE_URL: 'postgresql://x@127.0.0.1:54322/postgres',
    })).toThrow(MainProjectGuardError);
    expect(() => assertNotMainProject({
      POPPINS_MAIN_PROJECT_REF: ref, SUPABASE_URL: 'http://127.0.0.1:54321',
      DATABASE_URL: `postgresql://poppins_api.${ref}:clave@aws-1-ca-central-1.pooler.supabase.com:5432/postgres`,
    })).toThrow(/DATABASE_URL apunta al proyecto principal/);
    // El nombre en español de la orden también vale.
    expect(() => assertNotMainProject({
      POPPINS_PROYECTO_PRINCIPAL_REF: ref, SUPABASE_URL: `https://${ref}.supabase.co`,
    })).toThrow(MainProjectGuardError);
  });

  it('PR-131-003 · PB-01 · acepta la base local y otro proyecto distinto del principal [B1]', () => {
    expect(() => assertNotMainProject({
      POPPINS_MAIN_PROJECT_REF: ref, SUPABASE_URL: 'http://127.0.0.1:54321', DATABASE_URL: 'postgresql://poppins_api:x@127.0.0.1:54322/postgres',
    })).not.toThrow();
    expect(() => assertNotMainProject({
      POPPINS_MAIN_PROJECT_REF: ref, SUPABASE_URL: 'https://otroproyecto.supabase.co', DATABASE_URL: 'postgresql://x@db.otroproyecto.supabase.co/postgres',
    })).not.toThrow();
  });

  it('PR-131-004 · PB-01 · sin la referencia del proyecto principal solo admite una base local (falla cerrada) [B1]', () => {
    expect(() => assertNotMainProject({
      SUPABASE_URL: `https://${ref}.supabase.co`, DATABASE_URL: 'postgresql://x@127.0.0.1:54322/postgres',
    })).toThrow(/POPPINS_MAIN_PROJECT_REF/);
    expect(() => assertNotMainProject({})).toThrow(MainProjectGuardError);
    expect(() => assertNotMainProject({
      SUPABASE_URL: 'http://localhost:54321', DATABASE_URL: 'postgresql://poppins_api:x@localhost:54322/postgres',
    })).not.toThrow();
  });
});

describe('B1 · registro de versiones del esquema y base local (M-012)', () => {
  let db: PGlite;
  beforeAll(async () => { db = await createMigratedDb(); }, 120_000);
  afterAll(async () => { await db?.close(); });

  it('PR-131-005 · PB-02 · interno.version_esquema lista todas las migraciones del repositorio, desde M-000b [B1]', async () => {
    const files = listMigrationFiles().map(migrationCode);
    expect(files[0]).toBe('M-000b');
    const rows = await db.query<{ codigo: string }>('select codigo from interno.version_esquema order by codigo');
    const registered = new Set(rows.rows.map((r) => r.codigo));
    // Desde M-012 cada migración se registra a sí misma; M-012 registra las anteriores.
    for (const code of files) expect(registered, `falta ${code}`).toContain(code);
  });

  it('PR-131-006 · PB-02 · poppins_api solo lee e inserta en version_esquema; anon y authenticated no tocan nada [B1]', async () => {
    const priv = (role: string, p: string) => scalar<boolean>(db, 'select has_table_privilege($1, $2, $3)', [role, 'interno.version_esquema', p]);
    expect(await priv('poppins_api', 'SELECT')).toBe(true);
    expect(await priv('poppins_api', 'INSERT')).toBe(true);
    expect(await priv('poppins_api', 'UPDATE')).toBe(false);
    expect(await priv('poppins_api', 'DELETE')).toBe(false);
    for (const role of ['anon', 'authenticated']) expect(await priv(role, 'SELECT')).toBe(false);
  });

  it('PR-131-007 · PB-02 · la huella de columnas (Anexo B.1) cubre las tablas de public e interno y no cambia al repetir las migraciones [B1]', async () => {
    const before = (await db.query<{ tabla: string; huella: string }>(FINGERPRINT_SQL)).rows;
    expect(before.length).toBeGreaterThanOrEqual(41);
    expect(before.every((r) => /^[0-9a-f]{8}$/.test(r.huella))).toBe(true);
    // Las migraciones son idempotentes: volver a aplicarlas deja la misma huella.
    for (const file of listMigrationFiles()) await db.exec(fs.readFileSync(`db/migrations/${file}`, 'utf8'));
    const after = (await db.query<{ tabla: string; huella: string }>(FINGERPRINT_SQL)).rows;
    expect(after).toEqual(before);
  }, 120_000);

  it('PR-131-008 · el script de la base local aplica las migraciones en el mismo orden que la base efímera [B1]', () => {
    expect(migrationFiles()).toEqual(listMigrationFiles());
  });
});

describe('B1 · limpieza única de los datos de pruebas (scripts/one-time-test-data-cleanup.sql)', () => {
  let db: PGlite;
  beforeAll(async () => { db = await createMigratedDb(); }, 120_000);
  afterAll(async () => { await db?.close(); });

  it('PR-131-009 · borra bitácora, administradores, consentimientos y usuarios de Auth de @pruebas.poppins.invalid y no toca demo ni reales [B1]', async () => {
    const admin = async (correo: string): Promise<string> => scalar<string>(db,
      "insert into public.administrador (nombres, apellidos, correo, nivel_permiso) values ('A', 'B', $1, 'soporte') returning id_administrador", [correo]);
    const testAdmins = [await admin('prueba1@pruebas.poppins.invalid'), await admin('eliminado+9@pruebas.poppins.invalid')];
    const demoAdmin = await admin('ops@demo.poppins.invalid');
    const realAdmin = await admin('randy@poppinsrd.com');
    const referenced = await admin('prueba3@pruebas.poppins.invalid'); // la referencia un ticket: no se puede borrar
    const s = await seedBaseScenario(db);
    await db.query(
      "insert into public.ticket_soporte (id_responsable, id_administrador, codigo_ticket, tipo, prioridad) values ($1, $2, 'T-1', 'otro', 'baja')",
      [s.managerId, referenced]);
    for (const id of [...testAdmins, demoAdmin, realAdmin, referenced]) {
      await db.query("insert into public.bitacora_auditoria (id_administrador, accion, entidad_afectada) values ($1, 'x', 'y')", [id]);
    }
    const authTest = await scalar<string>(db, "insert into auth.users (email) values ('t@pruebas.poppins.invalid') returning id");
    const authReal = await scalar<string>(db, "insert into auth.users (email) values ('real@gmail.com') returning id");
    await db.query("insert into interno.consentimiento (id_auth, rol, version_politica, canal) values (null, 'hogar', 'prueba-2026-1', 'api'), ($1, 'hogar', '1.0', 'api'), ($2, 'hogar', '1.0', 'api')",
      [authTest, authReal]);

    const sql = fs.readFileSync('scripts/one-time-test-data-cleanup.sql', 'utf8');
    await db.exec(sql);

    const count = (q: string) => scalar<number>(db, `select count(*)::int from ${q}`);
    expect(await count("public.administrador where correo like '%@pruebas.poppins.invalid'")).toBe(1); // el referenciado por el ticket
    expect(await count("public.administrador where correo like '%@demo.poppins.invalid'")).toBe(1);
    expect(await count("public.administrador where correo = 'randy@poppinsrd.com'")).toBe(1);
    expect(await count('public.bitacora_auditoria')).toBe(2); // solo la del demo y la del real
    expect(await count("interno.consentimiento where version_politica like 'prueba-%'")).toBe(0);
    expect(await count('interno.consentimiento')).toBe(1); // solo el de la cuenta real
    expect(await count("auth.users where email like '%@pruebas.poppins.invalid'")).toBe(0);
    expect(await count("auth.users where email = 'real@gmail.com'")).toBe(1);
  });
});

describe('B1 · refresco de la demostración (db/seeds/003_demo_refresh.sql)', () => {
  let db: PGlite;
  beforeAll(async () => { db = await createMigratedDb(); }, 120_000);
  afterAll(async () => { await db?.close(); });

  it('PR-131-010 · completa los cupos de los próximos 21 días, cierra las reservas en ejecución viejas y reprograma las en camino; es idempotente [B1]', async () => {
    const demo = await seedBaseScenario(db, { emailDomain: '@demo.poppins.invalid' });
    const real = await seedBaseScenario(db, { emailDomain: '@empresa-real.com' });
    const oldTime = new Date(Date.now() - 30 * 3600_000).toISOString();
    const running = await seedBooking(db, demo, { state: 'en_ejecucion', serviceAt: oldTime, arrivedAt: oldTime, startedAt: oldTime });
    const enRoute = await seedBooking(db, demo, { state: 'en_camino', serviceAt: oldTime });
    const realRunning = await seedBooking(db, real, { state: 'en_ejecucion', serviceAt: oldTime, arrivedAt: oldTime, startedAt: oldTime });
    // Un hogar demo con la reserva en una empresa real también cuenta como demostración; el hogar real no.
    await db.query("insert into public.seguimiento (id_reserva, id_personal, evento_seguimiento, fecha_evento) values ($1, $2, 'en_camino', $3)", [enRoute, demo.staffId, oldTime]);

    const sql = fs.readFileSync('db/seeds/003_demo_refresh.sql', 'utf8');
    await db.exec(sql);
    await db.exec(sql); // idempotente

    const state = (id: string) => scalar<string>(db, 'select estado_reserva::text from public.reserva where id_reserva = $1', [id]);
    expect(await state(running)).toBe('completada');
    expect(await scalar<boolean>(db, 'select hora_fin_real is not null from public.reserva where id_reserva = $1', [running])).toBe(true);
    expect(await scalar<number>(db, "select count(*)::int from public.seguimiento where id_reserva = $1 and evento_seguimiento = 'completada'", [running])).toBe(1);
    expect(await state(enRoute)).toBe('en_camino');
    expect(await scalar<boolean>(db, "select fecha_hora > now() from public.reserva where id_reserva = $1", [enRoute])).toBe(true);
    expect(await state(realRunning)).toBe('en_ejecucion'); // no es de demostración

    const days = await scalar<number>(db,
      `select count(distinct (fecha_hora_inicio at time zone 'America/Santo_Domingo')::date)::int from public.cupo
        where id_empresa = $1 and fecha_hora_inicio >= now() - interval '1 day'`, [demo.companyId]);
    expect(days).toBeGreaterThanOrEqual(21);
    // La empresa real no recibe cupos nuevos (solo tenía el suyo).
    expect(await scalar<number>(db, 'select count(*)::int from public.cupo where id_empresa = $1', [real.companyId])).toBe(1);
    // Idempotencia: el segundo script no duplicó cupos.
    expect(await scalar<number>(db,
      `select count(*)::int - count(distinct (fecha_hora_inicio)) from public.cupo where id_empresa = $1`, [demo.companyId])).toBe(0);
  });
});
