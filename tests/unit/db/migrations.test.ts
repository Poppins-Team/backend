import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyFile, asAuthenticated, createReferenceDb, SQL_FILES } from '../../support/db/ephemeral-db.js';

/**
 * Migraciones del Anexo C sobre una base efímera (PGlite) con el esquema de referencia (CP1.5, paso 2).
 * Nada de esto toca Supabase: Randy aplica las migraciones en el SQL Editor.
 */

async function scalar<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<Record<string, T>>(sql, params);
  const row = r.rows[0];
  if (!row) throw new Error('la consulta no devolvió filas');
  return Object.values(row)[0] as T;
}

async function applyForward(db: PGlite): Promise<void> {
  await applyFile(db, 'm001');
  await applyFile(db, 'm002');
  await applyFile(db, 'm003');
  await applyFile(db, 'catalogSeed');
}

/** Personas y una reserva con personal asignado, para probar los canales de Realtime. */
interface Scenario {
  household: string;
  manager: string;
  invitedManager: string;
  staff: string;
  otherStaff: string;
  outsider: string;
  bookingId: string;
}

async function createScenario(db: PGlite): Promise<Scenario> {
  const ids = {
    household: randomUUID(), manager: randomUUID(), invitedManager: randomUUID(),
    staff: randomUUID(), otherStaff: randomUUID(), outsider: randomUUID(),
  };
  for (const id of Object.values(ids)) await db.query('insert into auth.users (id) values ($1)', [id]);

  const userId = await scalar<string>(db,
    `insert into public.usuario (id_auth, nombres, apellidos, correo) values ($1, 'Ana', 'Hogar', 'ana@x.invalid')
     returning id_usuario`, [ids.household]);
  const companyId = await scalar<string>(db,
    `insert into public.empresa (razon_social, nombre_comercial, rnc, correo_empresarial, telefono_contacto,
       direccion_fiscal, estado_operativo) values ('E SRL', 'E', '101', 'e@x.invalid', '809', 'Calle 1', 'certificada')
     returning id_empresa`);
  await db.query(
    `insert into public.responsable_empresa (id_empresa, id_auth, nombres, apellidos, correo, estado_cuenta)
     values ($1, $2, 'Rita', 'Activa', 'rita@x.invalid', 'activo'),
            ($1, $3, 'Iván', 'Invitado', 'ivan@x.invalid', 'invitado')`,
    [companyId, ids.manager, ids.invitedManager]);
  const zoneId = await scalar<string>(db,
    `insert into public.zona_empresa (id_empresa, zona, provincia) values ($1, 'Piantini', 'DN') returning id_zona_empresa`,
    [companyId]);
  const staffId = await scalar<string>(db,
    `insert into public.personal (id_zona_empresa, id_auth, nombres, apellidos, correo, estado_verificacion)
     values ($1, $2, 'Pedro', 'Asignado', 'pedro@x.invalid', 'aprobada') returning id_personal`,
    [zoneId, ids.staff]);
  await db.query(
    `insert into public.personal (id_zona_empresa, id_auth, nombres, apellidos, correo, estado_verificacion)
     values ($1, $2, 'Otro', 'Personal', 'otro@x.invalid', 'aprobada')`, [zoneId, ids.otherStaff]);
  const categoryId = await scalar<string>(db,
    "select id_categoria from public.categoria_servicio where nombre = 'Limpieza Express'");
  const slotId = await scalar<string>(db,
    `insert into public.cupo (id_empresa, fecha_hora_inicio, fecha_hora_fin, capacidad)
     values ($1, now() + interval '1 day', now() + interval '1 day 2 hours', 2) returning id_cupo`, [companyId]);
  const bookingId = await scalar<string>(db,
    `insert into public.reserva (codigo_reserva, id_usuario, id_empresa, id_personal, id_categoria, id_cupo,
       direccion_calle, direccion_sector, direccion_ciudad, fecha_hora, precio_categoria, subtotal, precio_total)
     values ('R-1', $1, $2, $3, $4, $5, 'Calle 2', 'Piantini', 'Santo Domingo', now() + interval '1 day', 1500, 1500, 1500)
     returning id_reserva`, [userId, companyId, staffId, categoryId, slotId]);
  await db.query(
    `insert into public.pago (id_reserva, monto_cobrado, metodo_pago, estado) values ($1, 1500, 'tarjeta_credito', 'aprobado')`,
    [bookingId]);
  return { ...ids, bookingId };
}

async function setBookingState(db: PGlite, bookingId: string, state: string): Promise<void> {
  await db.query('update public.reserva set estado_reserva = $2::public.estado_reserva where id_reserva = $1', [bookingId, state]);
}

/** ¿Ve `sub` un mensaje del canal? Se inserta como postgres y se lee como authenticated con RLS. */
async function canReceive(db: PGlite, sub: string, topic: string): Promise<boolean> {
  await db.query("insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', 'estado', '{}')", [topic]);
  const seen = await asAuthenticated(db, sub, topic, () =>
    scalar<number>(db, 'select count(*)::int from realtime.messages where topic = $1', [topic]));
  await db.query('delete from realtime.messages where topic = $1', [topic]);
  return seen > 0;
}

/** ¿Puede `sub` publicar `event` en el canal? La política de INSERT decide. */
async function canPublish(db: PGlite, sub: string, topic: string, event: string): Promise<boolean> {
  try {
    await asAuthenticated(db, sub, topic, () =>
      db.query("insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', $2, '{}')", [topic, event]));
    await db.query('delete from realtime.messages where topic = $1', [topic]);
    return true;
  } catch (e) {
    if (/row-level security/i.test((e as Error).message)) return false;
    throw e;
  }
}

describe('migraciones: lo que Supabase no permite', () => {
  it('PR-15-023 · ninguna migración altera tablas de los esquemas de Supabase (auth, realtime, storage): postgres no es su dueño [Anexo C]', () => {
    // En Supabase, postgres puede crear políticas sobre realtime.messages pero no alterar la tabla
    // ("must be owner of table messages", visto al aplicar M-003 el 2026-11-22). PGlite corre como superusuario y
    // no lo detecta, así que se revisa el texto.
    const files = [
      SQL_FILES.m001, SQL_FILES.m002, SQL_FILES.m003, SQL_FILES.m004, SQL_FILES.m005, SQL_FILES.m006, SQL_FILES.m009, SQL_FILES.m010, SQL_FILES.m011,
      SQL_FILES.m001Reverse, SQL_FILES.m002Reverse, SQL_FILES.m003Reverse, SQL_FILES.m004Reverse, SQL_FILES.m005Reverse,
      SQL_FILES.m006Reverse, SQL_FILES.m009Reverse, SQL_FILES.m010Reverse, SQL_FILES.m011Reverse,
    ];
    for (const file of files) {
      const sql = fs.readFileSync(file, 'utf8').replace(/--.*$/gm, '');
      expect(sql, file).not.toMatch(/\b(alter|drop|truncate)\s+table\s+(if\s+exists\s+)?(auth|realtime|storage)\./i);
    }
  });
});

describe('migraciones del Anexo C sobre una base efímera', () => {
  let db: PGlite;
  let s: Scenario;

  beforeAll(async () => {
    db = await createReferenceDb();
  }, 60_000);

  afterAll(async () => {
    await db?.close();
  });

  it('PR-15-001 · M-001, M-002, M-003 y la semilla se aplican sobre el esquema de referencia y una segunda vez no cambian nada [D-23, §11 CP1.5]', async () => {
    await applyForward(db);
    await applyForward(db);

    const tables = await db.query<{ t: string }>(
      "select table_name as t from information_schema.tables where table_schema = 'interno' order by 1");
    expect(tables.rows.map((r) => r.t)).toEqual(['consentimiento', 'idempotencia', 'intento_pago', 'outbox']);
    const policies = await db.query<{ p: string }>(
      "select policyname as p from pg_policies where schemaname = 'realtime' order by 1");
    expect(policies.rows.map((r) => r.p)).toEqual(['poppins_reserva_publicar', 'poppins_reserva_recibir']);
    const categories = await db.query<{ nombre: string; precio_referencial: string | null }>(
      'select nombre, precio_referencial from public.categoria_servicio');
    expect(categories.rows.sort((a, b) => a.nombre.localeCompare(b.nombre))).toEqual([
      { nombre: 'Limpieza Express', precio_referencial: null },
      { nombre: 'Limpieza por Mudanza', precio_referencial: null },
      { nombre: 'Limpieza Profunda', precio_referencial: null },
    ]);
  });

  it('PR-15-002 · M-001: las 4 tablas de interno tienen RLS; poppins_api tiene sus privilegios (consentimiento solo SELECT e INSERT) y anon/authenticated ninguno [RS-24, RN-14]', async () => {
    const rls = await db.query<{ t: string; rls: boolean }>(
      `select c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'interno' and c.relkind = 'r' order by 1`);
    expect(rls.rows.every((r) => r.rls)).toBe(true);

    const privilege = (role: string, table: string, priv: string) =>
      scalar<boolean>(db, 'select has_table_privilege($1, $2, $3)', [role, `interno.${table}`, priv]);
    for (const t of ['outbox', 'intento_pago', 'idempotencia']) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(await privilege('poppins_api', t, p)).toBe(true);
    }
    expect(await privilege('poppins_api', 'consentimiento', 'SELECT')).toBe(true);
    expect(await privilege('poppins_api', 'consentimiento', 'INSERT')).toBe(true);
    expect(await privilege('poppins_api', 'consentimiento', 'UPDATE')).toBe(false);
    expect(await privilege('poppins_api', 'consentimiento', 'DELETE')).toBe(false);
    for (const role of ['anon', 'authenticated']) {
      for (const t of ['outbox', 'consentimiento', 'intento_pago', 'idempotencia']) {
        expect(await privilege(role, t, 'SELECT')).toBe(false);
        expect(await privilege(role, t, 'INSERT')).toBe(false);
      }
    }
    expect(await scalar<boolean>(db, "select has_schema_privilege('anon', 'interno', 'USAGE')")).toBe(false);

    // Restricciones de datos: estados fuera de la lista se rechazan.
    await expect(db.query("insert into interno.outbox (tipo_evento, agregado, id_agregado, estado) values ('x', 'reserva', gen_random_uuid(), 'otro')"))
      .rejects.toThrow(/ck_outbox_estado/);
  });

  it('PR-15-003 · M-002: nivel_permiso_admin incluye superadmin y acepta un administrador de ese nivel [D-20, D-21]', async () => {
    const levels = await db.query<{ v: string }>(
      "select enumlabel as v from pg_enum where enumtypid = 'public.nivel_permiso_admin'::regtype order by enumsortorder");
    expect(levels.rows.map((r) => r.v)).toEqual(['superadmin', 'operaciones', 'soporte', 'finanzas']);
    await db.query(
      "insert into public.administrador (nombres, apellidos, correo, nivel_permiso) values ('S', 'A', 'sa@x.invalid', 'superadmin')");
    expect(await scalar<number>(db, "select count(*)::int from public.administrador where nivel_permiso = 'superadmin'")).toBe(1);
  });

  it('PR-15-004 · M-003: reciben el hogar dueño, el responsable activo y el personal asignado solo en confirmada, en_camino y en_ejecucion [RS-19]', async () => {
    s = await createScenario(db);
    const topic = `reserva:${s.bookingId}`;
    const parties = [s.household, s.manager, s.staff];

    await setBookingState(db, s.bookingId, 'confirmada');
    for (const p of parties) expect(await canReceive(db, p, topic)).toBe(true);
    for (const state of ['en_camino', 'en_ejecucion']) {
      await setBookingState(db, s.bookingId, state);
      for (const p of parties) expect(await canReceive(db, p, topic)).toBe(true);
    }
    // Ajenos: otra persona, un responsable invitado y personal no asignado.
    for (const p of [s.outsider, s.invitedManager, s.otherStaff]) expect(await canReceive(db, p, topic)).toBe(false);

    // Fuera de los estados del servicio nadie recibe.
    await setBookingState(db, s.bookingId, 'completada');
    for (const p of parties) expect(await canReceive(db, p, topic)).toBe(false);

    // Temas mal formados o de una reserva inexistente.
    await setBookingState(db, s.bookingId, 'en_camino');
    expect(await canReceive(db, s.household, `reserva:${s.bookingId}x`)).toBe(false);
    expect(await canReceive(db, s.household, `empresa:${s.bookingId}`)).toBe(false);
    expect(await canReceive(db, s.household, `reserva:${randomUUID()}`)).toBe(false);

    // Una cuenta de hogar suspendida deja de recibir (decisión provisional de M-003).
    await db.query("update public.usuario set estado_cuenta = 'suspendida' where id_auth = $1", [s.household]);
    expect(await canReceive(db, s.household, topic)).toBe(false);
    await db.query("update public.usuario set estado_cuenta = 'activa' where id_auth = $1", [s.household]);
  });

  it('PR-15-005 · M-003: solo el personal asignado publica `posicion`, y solo en en_camino o en_ejecucion [RS-18, RS-19]', async () => {
    const topic = `reserva:${s.bookingId}`;
    for (const state of ['en_camino', 'en_ejecucion']) {
      await setBookingState(db, s.bookingId, state);
      expect(await canPublish(db, s.staff, topic, 'posicion')).toBe(true);
      expect(await canPublish(db, s.staff, topic, 'estado')).toBe(false);
      for (const p of [s.household, s.manager, s.otherStaff, s.outsider]) {
        expect(await canPublish(db, p, topic, 'posicion')).toBe(false);
      }
    }
    await setBookingState(db, s.bookingId, 'confirmada');
    expect(await canPublish(db, s.staff, topic, 'posicion')).toBe(false);

    // Sin sesión no hay nada: anon no ejecuta la función ni ve el esquema.
    expect(await scalar<boolean>(db,
      "select has_function_privilege('anon', 'interno.puede_usar_canal_reserva(text, boolean)', 'EXECUTE')")).toBe(false);
  });

  it('PR-73-005 · M-005: el personal asignado publica en en_camino y en_ejecucion sin condición de evento; nadie más, ni en confirmada; la reversa vuelve a M-003 [RS-19, CP7.3]', async () => {
    const topic = `reserva:${s.bookingId}`;
    for (let i = 0; i < 2; i++) await applyFile(db, 'm005');
    for (const state of ['en_camino', 'en_ejecucion']) {
      await setBookingState(db, s.bookingId, state);
      // Realtime decide la escritura sin el nombre del evento: con M-005 cualquier evento del asignado pasa.
      expect(await canPublish(db, s.staff, topic, 'posicion')).toBe(true);
      expect(await canPublish(db, s.staff, topic, 'otro')).toBe(true);
      for (const p of [s.household, s.manager, s.otherStaff, s.outsider]) expect(await canPublish(db, p, topic, 'posicion')).toBe(false);
    }
    await setBookingState(db, s.bookingId, 'confirmada');
    expect(await canPublish(db, s.staff, topic, 'posicion')).toBe(false);
    await setBookingState(db, s.bookingId, 'completada');
    expect(await canPublish(db, s.staff, topic, 'posicion')).toBe(false);

    await applyFile(db, 'm005Reverse');
    await setBookingState(db, s.bookingId, 'en_camino');
    expect(await canPublish(db, s.staff, topic, 'otro')).toBe(false);
    expect(await canPublish(db, s.staff, topic, 'posicion')).toBe(true);
    await setBookingState(db, s.bookingId, 'confirmada');
  });

  it('PR-15-006 · la reversa de M-002 se niega mientras exista un administrador superadmin [Anexo C]', async () => {
    await expect(applyFile(db, 'm002Reverse')).rejects.toThrow(/superadmin/);
    // El script corre en una transacción: la excepción la deja abortada (el SQL Editor la revierte solo).
    await db.exec('rollback');
    const levels = await scalar<number>(db, "select count(*)::int from pg_enum where enumtypid = 'public.nivel_permiso_admin'::regtype");
    expect(levels).toBe(4);
  });

  it('PR-15-007 · las reversas dejan el esquema de referencia, son idempotentes y las migraciones se pueden volver a aplicar [Anexo C]', async () => {
    // Datos que bloquean las reversas: se quitan como lo haría Randy antes de revertir.
    await db.query("delete from public.administrador where nivel_permiso = 'superadmin'");
    for (let i = 0; i < 2; i++) {
      await applyFile(db, 'm003Reverse');
      await applyFile(db, 'm002Reverse');
      await applyFile(db, 'm001Reverse');
    }
    expect(await scalar<number>(db, "select count(*)::int from pg_namespace where nspname = 'interno'")).toBe(0);
    expect(await scalar<number>(db, "select count(*)::int from pg_policies where schemaname = 'realtime'")).toBe(0);
    const levels = await db.query<{ v: string }>(
      "select enumlabel as v from pg_enum where enumtypid = 'public.nivel_permiso_admin'::regtype order by enumsortorder");
    expect(levels.rows.map((r) => r.v)).toEqual(['operaciones', 'soporte', 'finanzas']);
    // La columna sigue funcionando con el tipo recreado.
    await db.query("insert into public.administrador (nombres, apellidos, correo, nivel_permiso) values ('O', 'P', 'op@x.invalid', 'operaciones')");

    await applyForward(db);
    expect(await scalar<number>(db, "select count(*)::int from information_schema.tables where table_schema = 'interno'")).toBe(4);
  });
});
