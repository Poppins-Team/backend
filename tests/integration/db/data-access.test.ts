import tls from 'node:tls';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Conflict, ValidationError, ExternalServiceUnavailable } from '../../../src/shared/errors.js';
import { nullLogger } from '../../../src/shared/log.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { createPool } from '../../../src/infrastructure/db/pool.js';
import { isLoopbackDatabaseUrl } from '../../../src/shared/database-url.js';
import { translatePgError } from '../../../src/infrastructure/db/pg-errors.js';
import { clientOf, PgUnitOfWork } from '../../../src/infrastructure/db/unit-of-work.pg.js';
import { mark } from '../../support/test-run.js';
import { realConfig } from '../../support/real-env.js';

/**
 * Contra el proyecto real, conectando como `poppins_api` (§8.1). Solo se escribe en `categoria_servicio` con
 * nombres marcados `[PRUEBA <ID_CORRIDA>]` y al final se borran **solo** los ids creados aquí.
 */
const config = realConfig();
// Avisos del proceso desde que carga el archivo (PR-13-025). pg avisa una sola vez por proceso, por eso se
// escucha antes de abrir cualquier pool.
const warnings: string[] = [];
process.on('warning', (w) => warnings.push(`${w.name}: ${w.message}`));
let pool: Pool;
const created: string[] = [];
/** La base local de pruebas (Supabase CLI) no usa TLS; la de Supabase en la nube sí (RS-14). */
const localDatabase = isLoopbackDatabaseUrl(config.db.url);

beforeAll(() => {
  pool = createPool({ url: config.db.url, caPath: config.db.caPath, size: 3, statementTimeoutMs: 5000, logger: nullLogger });
});

afterAll(async () => {
  if (created.length > 0) {
    await pool.query('delete from public.categoria_servicio where id_categoria = any($1::uuid[])', [created]);
    const remaining = await pool.query('select count(*)::int as n from public.categoria_servicio where id_categoria = any($1::uuid[])', [created]);
    expect(remaining.rows[0].n).toBe(0);
  }
  await pool.end();
});

async function insertCategory(client: { query: Pool['query'] }, name: string, price: string | null = null): Promise<string> {
  const r = await client.query<{ id_categoria: string }>(
    "insert into public.categoria_servicio (nombre, precio_referencial, codigo) values ($1, $2, 'c' || substr(md5($1), 1, 12)) returning id_categoria",
    [name, price],
  );
  const id = r.rows[0]?.id_categoria ?? '';
  created.push(id);
  return id;
}

describe('acceso a datos contra Supabase real', () => {
  it('PR-13-016 · el pool conecta como poppins_api con TLS verificado contra el CA de Supabase [RS-09, RS-14, D-3]', async () => {
    const r = await pool.query<{ usuario: string; ssl: boolean }>(
      'select current_user as usuario, (select ssl from pg_stat_ssl where pid = pg_backend_pid()) as ssl',
    );
    expect(r.rows[0]).toEqual({ usuario: 'poppins_api', ssl: !localDatabase });
  });

  it.skipIf(localDatabase)('PR-13-017 · con un CA que no es el de Supabase la conexión se rechaza y responde 503, y sin CA el pool no se crea [RS-14, RS-22]', async () => {
    const foreign = createPool({
      url: config.db.url, caPath: '', ca: tls.rootCertificates[0] ?? '', size: 1, statementTimeoutMs: 5000, logger: nullLogger,
    });
    try {
      let error: unknown;
      try {
        await foreign.query('select 1');
      } catch (e) {
        error = translatePgError(e);
      }
      expect(error).toBeInstanceOf(ExternalServiceUnavailable);
    } finally {
      await foreign.end();
    }
    expect(() => createPool({ url: config.db.url, caPath: 'certs/no-existe.crt', size: 1, statementTimeoutMs: 1, logger: nullLogger }))
      .toThrow(/certificado raíz/);
  });

  it('PR-13-018 · una transacción con commit deja la fila visible fuera de ella [RS-13]', async () => {
    const uow = new PgUnitOfWork(pool);
    const name = `${mark()} commit`;
    const id = await uow.run((tx) => insertCategory(clientOf(tx), name));
    const r = await pool.query('select nombre from public.categoria_servicio where id_categoria = $1', [id]);
    expect(r.rows[0]?.nombre).toBe(name);
  });

  it('PR-13-019 · un error dentro de la transacción hace rollback y no deja la fila [RS-13]', async () => {
    const uow = new PgUnitOfWork(pool);
    const name = `${mark()} rollback`;
    let id = '';
    await expect(
      uow.run(async (tx) => {
        id = await insertCategory(clientOf(tx), name);
        throw new Conflict('fallo a propósito', 'prueba');
      }),
    ).rejects.toMatchObject({ code: 'prueba' });
    const r = await pool.query('select count(*)::int as n from public.categoria_servicio where id_categoria = $1', [id]);
    expect(r.rows[0]?.n).toBe(0);
  });

  it('PR-13-020 · un 23505 real se traduce a Conflicto "duplicado" sin el texto de PostgreSQL [RS-22, RS-13]', async () => {
    const uow = new PgUnitOfWork(pool);
    const name = `${mark()} duplicado`;
    await uow.run((tx) => insertCategory(clientOf(tx), name));
    let error: unknown;
    try {
      await uow.run((tx) => insertCategory(clientOf(tx), name));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Conflict);
    expect((error as Conflict).code).toBe('duplicate');
    expect((error as Conflict).message).not.toMatch(/categoria_servicio|nombre_key|duplicate key/);
  });

  it('PR-13-021 · un CHECK real (precio negativo) y un uuid inválido se traducen a 400 [RS-08]', async () => {
    const uow = new PgUnitOfWork(pool);
    let check: unknown;
    try {
      await uow.run((tx) => insertCategory(clientOf(tx), `${mark()} negativo`, '-1.00'));
    } catch (e) {
      check = e;
    }
    expect(check).toBeInstanceOf(ValidationError);
    expect((check as ValidationError).code).toBe('constraint_violation');

    let uuid: unknown;
    try {
      await pool.query('select 1 from public.categoria_servicio where id_categoria = $1', ['no-es-uuid']);
    } catch (e) {
      uuid = translatePgError(e);
    }
    expect((uuid as ValidationError).code).toBe('invalid_format');
  });

  it('PR-13-022 · una sentencia que supera statement_timeout se cancela y responde 503 [RS-22]', async () => {
    const slow = createPool({ url: config.db.url, caPath: config.db.caPath, size: 1, statementTimeoutMs: 300, logger: nullLogger });
    try {
      let error: unknown;
      try {
        await slow.query('select pg_sleep(2)');
      } catch (e) {
        error = translatePgError(e);
      }
      expect(error).toBeInstanceOf(ExternalServiceUnavailable);
      expect((error as ExternalServiceUnavailable).code).toBe('db_timeout');
    } finally {
      await slow.end();
    }
  });

  it('PR-13-025 · una conexión nueva fija statement_timeout antes de entregarse: la primera consulta ya lo ve y pg no avisa de consultas encoladas [RS-22]', async () => {
    const fresh = createPool({ url: config.db.url, caPath: config.db.caPath, size: 1, statementTimeoutMs: 1234, logger: nullLogger });
    try {
      const r = await fresh.query<{ statement_timeout: string }>('show statement_timeout');
      expect(r.rows[0]?.statement_timeout).toBe('1234ms');
      await new Promise((resolve) => setImmediate(resolve));
      expect(warnings.filter((w) => w.includes('already executing a query'))).toEqual([]);
    } finally {
      await fresh.end();
    }
  });

  it('PR-13-023 · un campo cifrado se guarda como v1:… sin el texto claro y se recupera igual [S10, RS-15]', async () => {
    const cipher = new FieldCipher(config.encryptionKey);
    const plain = 'CANARIO-dato-restringido-001';
    const id = await insertCategory(pool, `${mark()} cifrado`);
    await pool.query('update public.categoria_servicio set descripcion = $1 where id_categoria = $2', [
      cipher.encrypt(plain, 'categoria_servicio.descripcion'), id,
    ]);
    const raw = await pool.query<{ descripcion: string }>('select descripcion from public.categoria_servicio where id_categoria = $1', [id]);
    const saved = raw.rows[0]?.descripcion ?? '';
    expect(FieldCipher.isEncrypted(saved)).toBe(true);
    expect(saved).not.toContain('CANARIO');
    expect(cipher.decrypt(saved, 'categoria_servicio.descripcion')).toBe(plain);
  });
});
