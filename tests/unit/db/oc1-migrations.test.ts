import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyFile, createReferenceDb } from '../../support/db/ephemeral-db.js';

/**
 * Migraciones de la OC-1 (M-006 a M-010) sobre una base efímera (PGlite). Nada de esto toca Supabase: Randy las aplica
 * en el SQL Editor.
 */
async function scalar<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<Record<string, T>>(sql, params);
  const row = r.rows[0];
  if (!row) throw new Error('la consulta no devolvió filas');
  return Object.values(row)[0] as T;
}

describe('migraciones de la OC-1 sobre una base efímera', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createReferenceDb();
    await applyFile(db, 'm001');
  }, 60_000);

  afterAll(async () => {
    await db?.close();
  });

  it('PR-105-005 · M-006: crea interno.parametro con RLS, poppins_api solo con SELECT, INSERT y UPDATE, anon y authenticated sin nada; es idempotente y su reversa la borra [DC-9, RS-24]', async () => {
    await applyFile(db, 'm006');
    await applyFile(db, 'm006');
    expect(await scalar<boolean>(db, "select relrowsecurity from pg_class where oid = 'interno.parametro'::regclass")).toBe(true);
    const privilege = (role: string, priv: string) => scalar<boolean>(db, 'select has_table_privilege($1, $2, $3)', [role, 'interno.parametro', priv]);
    for (const p of ['SELECT', 'INSERT', 'UPDATE']) expect(await privilege('poppins_api', p)).toBe(true);
    expect(await privilege('poppins_api', 'DELETE')).toBe(false);
    for (const role of ['anon', 'authenticated']) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(await privilege(role, p)).toBe(false);
    }

    await applyFile(db, 'm006Reverse');
    await applyFile(db, 'm006Reverse');
    expect(await scalar<boolean>(db, "select to_regclass('interno.parametro') is null")).toBe(true);
  });

  it('PR-105-006 · M-006: la base rechaza claves desconocidas, porcentajes fuera de 0 a 100, minutos fuera de rango y SLA no positivos, aunque se fuerce por SQL [DC-9]', async () => {
    await applyFile(db, 'm006');
    const insert = (clave: string, valor: number | null) => db.query('insert into interno.parametro (clave, valor) values ($1, $2)', [clave, valor]);
    await expect(insert('otra_clave', 1)).rejects.toThrow(/ck_parametro_clave/);
    await expect(insert('itbis', 101)).rejects.toThrow(/ck_parametro_valor/);
    await expect(insert('comision_por_defecto', -1)).rejects.toThrow(/ck_parametro_valor/);
    await expect(insert('itbis', null)).rejects.toThrow(/ck_parametro_valor/);
    await expect(insert('tolerancia_puntualidad_minutos', 1_441)).rejects.toThrow(/ck_parametro_valor/);
    await expect(insert('sla_horas_alta', 0)).rejects.toThrow(/ck_parametro_valor/);
    await insert('itbis', 18);
    await insert('sla_horas_alta', null);
    await insert('sla_horas_media', 48);
    expect(await scalar<number>(db, 'select count(*)::int from interno.parametro')).toBe(3);

    // El administrador que cambió un valor puede borrarse: la fila queda sin autor.
    const adminId = await scalar<string>(db,
      "insert into public.administrador (nombres, apellidos, correo, nivel_permiso) values ('A', 'B', 'a@x.invalid', 'operaciones') returning id_administrador");
    await db.query("update interno.parametro set id_administrador = $1 where clave = 'itbis'", [adminId]);
    await db.query('delete from public.administrador where id_administrador = $1', [adminId]);
    expect(await scalar<string | null>(db, "select id_administrador from interno.parametro where clave = 'itbis'")).toBeNull();
  });

  it('PR-102-008 · M-009: agrega hora_llegada_real, el CHECK de llegada e inicio y la validación de en_ejecucion; es idempotente y su reversa los quita [DC-5]', async () => {
    const hasColumn = () => scalar<boolean>(db, "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reserva' and column_name = 'hora_llegada_real')");
    const hasCheck = () => scalar<boolean>(db, "select exists (select 1 from pg_constraint where conname = 'ck_reserva_llegada_inicio')");
    const functionText = () => scalar<string>(db, "select pg_get_functiondef('public.fn_validar_reserva'::regproc)");

    expect(await hasColumn()).toBe(false);
    await applyFile(db, 'm009');
    await applyFile(db, 'm009');
    expect(await hasColumn()).toBe(true);
    expect(await hasCheck()).toBe(true);
    expect(await functionText()).toContain('hora_llegada_real');

    await applyFile(db, 'm009Reverse');
    await applyFile(db, 'm009Reverse');
    expect(await hasColumn()).toBe(false);
    expect(await hasCheck()).toBe(false);
    expect(await functionText()).not.toContain('hora_llegada_real');
    await applyFile(db, 'm009');
    expect(await hasColumn()).toBe(true);
  });

  it('PR-106-013 · M-007: crea interno.dispositivo con RLS, poppins_api con SELECT, INSERT, UPDATE y DELETE, anon y authenticated sin nada; el token es único, la plataforma solo android o ios y se borra con la cuenta; es idempotente y su reversa la borra [DC-8]', async () => {
    await applyFile(db, 'm007');
    await applyFile(db, 'm007');
    expect(await scalar<boolean>(db, "select relrowsecurity from pg_class where oid = 'interno.dispositivo'::regclass")).toBe(true);
    const privilege = (role: string, priv: string) => scalar<boolean>(db, 'select has_table_privilege($1, $2, $3)', [role, 'interno.dispositivo', priv]);
    for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(await privilege('poppins_api', p)).toBe(true);
    for (const role of ['anon', 'authenticated']) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(await privilege(role, p)).toBe(false);
    }

    const authId = randomUUID();
    await db.query('insert into auth.users (id) values ($1)', [authId]);
    const insert = (token: string, platform = 'android') => db.query('insert into interno.dispositivo (id_auth, token, plataforma) values ($1, $2, $3)', [authId, token, platform]);
    await insert('token-1');
    await expect(insert('token-1')).rejects.toThrow(/uq_dispositivo_token/);
    await expect(insert('token-2', 'windows')).rejects.toThrow(/ck_dispositivo_plataforma/);
    await expect(insert('')).rejects.toThrow(/ck_dispositivo_token/);
    await db.query('delete from auth.users where id = $1', [authId]);
    expect(await scalar<number>(db, 'select count(*)::int from interno.dispositivo')).toBe(0);

    await applyFile(db, 'm007Reverse');
    await applyFile(db, 'm007Reverse');
    expect(await scalar<boolean>(db, "select to_regclass('interno.dispositivo') is null")).toBe(true);
  });

  it('PR-108-001 · M-008: agrega las coordenadas a la dirección y a la reserva con el rango de República Dominicana y ambas o ninguna; es idempotente y su reversa las quita [DC-7]', async () => {
    const columns = () => scalar<number>(db,
      "select count(*)::int from information_schema.columns where table_schema = 'public' and ((table_name = 'direccion' and column_name in ('latitud', 'longitud')) or (table_name = 'reserva' and column_name in ('direccion_latitud', 'direccion_longitud')))");
    expect(await columns()).toBe(0);
    await applyFile(db, 'm008');
    await applyFile(db, 'm008');
    expect(await columns()).toBe(4);

    const authId = randomUUID();
    await db.query('insert into auth.users (id) values ($1)', [authId]);
    const userId = await scalar<string>(db,
      "insert into public.usuario (id_auth, nombres, apellidos, correo) values ($1, 'G', 'H', 'g@x.invalid') returning id_usuario", [authId]);
    const insert = (lat: number | null, lng: number | null) => db.query(
      "insert into public.direccion (id_usuario, calle, sector, ciudad, latitud, longitud) values ($1, 'Calle 1', 'Sector', 'Santo Domingo', $2, $3)", [userId, lat, lng]);
    await insert(null, null);
    await insert(18.4861, -69.9312);
    for (const [lat, lng] of [[18.4861, null], [null, -69.9312], [40.7, -69.9], [18.4, -80], [20.1, -69.9], [17.2, -69.9]] as const) {
      await expect(insert(lat, lng)).rejects.toThrow(/ck_direccion_coordenadas/);
    }
    const reservaCheck = await scalar<string>(db, "select pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_reserva_coordenadas'");
    expect(reservaCheck).toContain('direccion_latitud');

    await applyFile(db, 'm008Reverse');
    await applyFile(db, 'm008Reverse');
    expect(await columns()).toBe(0);
  });

  it('PR-105-009 · M-010: agrega valor_anterior y valor_nuevo a la bitácora y la marca al método de pago (nulos; la marca solo admite visa, mastercard, american_express u otra); es idempotente y la reversa lo quita [CO-3, CO-5, RS-21]', async () => {
    const columns = () => db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'bitacora_auditoria' and column_name in ('valor_anterior', 'valor_nuevo') order by 1");
    expect((await columns()).rows).toEqual([]);
    await applyFile(db, 'm010');
    await applyFile(db, 'm010');
    expect((await columns()).rows.map((r) => r.column_name)).toEqual(['valor_anterior', 'valor_nuevo']);
    const adminId = await scalar<string>(db,
      "insert into public.administrador (nombres, apellidos, correo, nivel_permiso) values ('C', 'D', 'c@x.invalid', 'operaciones') returning id_administrador");
    await db.query("insert into public.bitacora_auditoria (id_administrador, accion, entidad_afectada) values ($1, 'cambiar_parametro', 'parametro')", [adminId]);
    expect(await scalar<string | null>(db, 'select valor_anterior from public.bitacora_auditoria')).toBeNull();
    const authId = randomUUID();
    await db.query('insert into auth.users (id) values ($1)', [authId]);
    const userId = await scalar<string>(db,
      "insert into public.usuario (id_auth, nombres, apellidos, correo) values ($1, 'E', 'F', 'e@x.invalid') returning id_usuario", [authId]);
    const insert = (brand: string | null) => db.query(
      "insert into public.metodo_pago (id_usuario, metodo_pago_tipo, ultimos_digitos, token_pasarela, marca) values ($1, 'tarjeta_credito', 'x', 'y', $2)", [userId, brand]);
    await insert(null);
    await insert('visa');
    await expect(insert('discover')).rejects.toThrow(/ck_metodo_pago_marca/);
    await applyFile(db, 'm010Reverse');
    await applyFile(db, 'm010Reverse');
    expect((await columns()).rows).toEqual([]);
    expect(await scalar<boolean>(db, "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'metodo_pago' and column_name = 'marca')")).toBe(false);
  });
});
