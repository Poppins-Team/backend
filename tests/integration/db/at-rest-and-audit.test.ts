import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CifradorCampos } from '../../../src/infrastructure/db/field-cipher.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * CP8.1 contra el proyecto real, con el pool de la API (`poppins_api`):
 * - S10: una consulta directa sobre TODA la base muestra cifrados los campos de RS-15 (D-11);
 * - S15: `poppins_api` no puede modificar ni borrar la bitácora (RS-21), ni siquiera sin filas afectadas.
 */
let run: TestRunContext;

beforeAll(async () => {
  run = await startTestRun();
}, 60_000);

afterAll(async () => {
  await run.finish();
}, 60_000);

/** Los 4 campos de RS-15 (D-11) en cada tabla donde existen (information_schema, CP8.1). */
const ENCRYPTED_COLUMNS = [
  ['public.usuario', 'documento_identidad'],
  ['public.personal', 'documento_identidad'],
  ['public.metodo_pago', 'ultimos_digitos'],
  ['public.metodo_pago', 'token_pasarela'],
  ['public.documento_verificacion_empresa', 'archivo_url'],
  ['public.documento_verificacion_personal', 'archivo_url'],
  ['public.evidencia_reserva', 'archivo_url'],
] as const;

describe('cifrado en reposo y bitácora (CP8.1)', () => {
  it('PR-81-010 · poppins_api no puede hacer UPDATE, DELETE ni TRUNCATE en la bitácora: 42501 aunque no afecte filas [S15, RS-21]', async () => {
    for (const sql of [
      'update public.bitacora_auditoria set accion = accion where false',
      'delete from public.bitacora_auditoria where false',
      'truncate public.bitacora_auditoria',
    ]) {
      await expect(run.pool.query(sql), sql).rejects.toMatchObject({ code: '42501' });
    }
    // Lo que sí puede: leer e insertar (el repositorio de mandato I).
    await expect(run.pool.query('select 1 from public.bitacora_auditoria limit 1')).resolves.toBeDefined();
  });

  it('PR-81-011 · una consulta directa sobre toda la base muestra cifrados (v1:…) los 4 campos de RS-15 en sus 7 columnas [S10, RS-15, D-11]', async () => {
    // Las columnas siguen existiendo: si el esquema cambia, la lista se revisa.
    const existing = (await run.pool.query<{ t: string; c: string }>(
      `select table_schema || '.' || table_name as t, column_name as c from information_schema.columns
        where column_name in ('documento_identidad', 'ultimos_digitos', 'token_pasarela', 'archivo_url') and table_schema in ('public', 'interno')`)).rows;
    expect(existing.map((r) => `${r.t}.${r.c}`).sort()).toEqual(ENCRYPTED_COLUMNS.map(([t, c]) => `${t}.${c}`).sort());

    // Solo lectura, sobre todas las filas (no solo las de la corrida). Cada camino de escritura de la API ya tiene su
    // prueba con datos (métodos de pago PR-32-005, documentos del registro, evidencias PR-51-016); este escaneo
    // comprueba además que nada en la base, de ninguna corrida ni de la API, quedó en claro.
    const plain: string[] = [];
    for (const [table, column] of ENCRYPTED_COLUMNS) {
      const r = await run.pool.query<{ v: string }>(`select ${column} as v from ${table} where ${column} is not null`);
      for (const row of r.rows) if (!CifradorCampos.estaCifrado(row.v)) plain.push(`${table}.${column}`);
    }
    expect(plain).toEqual([]);
  });
});
