import tls from 'node:tls';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Conflicto, ErrorValidacion, ServicioExternoNoDisponible } from '../../../src/compartido/errores.js';
import { loggerNulo } from '../../../src/compartido/log.js';
import { CifradorCampos } from '../../../src/infraestructura/bd/cifrador-campos.js';
import { crearPool } from '../../../src/infraestructura/bd/pool.js';
import { traducirErrorPg } from '../../../src/infraestructura/bd/errores-pg.js';
import { clienteDe, UnidadDeTrabajoPg } from '../../../src/infraestructura/bd/unidad-de-trabajo.pg.js';
import { marca } from '../../apoyo/corrida.js';
import { configuracionReal } from '../../apoyo/entorno-real.js';

/**
 * Contra el proyecto real, conectando como `poppins_api` (§8.1). Solo se escribe en `categoria_servicio` con
 * nombres marcados `[PRUEBA <ID_CORRIDA>]` y al final se borran **solo** los ids creados aquí.
 */
const config = configuracionReal();
let pool: Pool;
const creadas: string[] = [];

beforeAll(() => {
  pool = crearPool({ url: config.bd.url, caRuta: config.bd.caRuta, tamano: 3, statementTimeoutMs: 5000, logger: loggerNulo });
});

afterAll(async () => {
  if (creadas.length > 0) {
    await pool.query('delete from public.categoria_servicio where id_categoria = any($1::uuid[])', [creadas]);
    const quedan = await pool.query('select count(*)::int as n from public.categoria_servicio where id_categoria = any($1::uuid[])', [creadas]);
    expect(quedan.rows[0].n).toBe(0);
  }
  await pool.end();
});

async function insertarCategoria(cliente: { query: Pool['query'] }, nombre: string, precio: string | null = null): Promise<string> {
  const r = await cliente.query<{ id_categoria: string }>(
    'insert into public.categoria_servicio (nombre, precio_referencial) values ($1, $2) returning id_categoria',
    [nombre, precio],
  );
  const id = r.rows[0]?.id_categoria ?? '';
  creadas.push(id);
  return id;
}

describe('acceso a datos contra Supabase real', () => {
  it('PR-13-016 · el pool conecta como poppins_api con TLS verificado contra el CA de Supabase [RS-09, RS-14, D-3]', async () => {
    const r = await pool.query<{ usuario: string; ssl: boolean }>(
      'select current_user as usuario, (select ssl from pg_stat_ssl where pid = pg_backend_pid()) as ssl',
    );
    expect(r.rows[0]).toEqual({ usuario: 'poppins_api', ssl: true });
  });

  it('PR-13-017 · con un CA que no es el de Supabase la conexión se rechaza y responde 503, y sin CA el pool no se crea [RS-14, RS-22]', async () => {
    const ajeno = crearPool({
      url: config.bd.url, caRuta: '', ca: tls.rootCertificates[0] ?? '', tamano: 1, statementTimeoutMs: 5000, logger: loggerNulo,
    });
    try {
      let error: unknown;
      try {
        await ajeno.query('select 1');
      } catch (e) {
        error = traducirErrorPg(e);
      }
      expect(error).toBeInstanceOf(ServicioExternoNoDisponible);
    } finally {
      await ajeno.end();
    }
    expect(() => crearPool({ url: config.bd.url, caRuta: 'certs/no-existe.crt', tamano: 1, statementTimeoutMs: 1, logger: loggerNulo }))
      .toThrow(/certificado raíz/);
  });

  it('PR-13-018 · una transacción con commit deja la fila visible fuera de ella [RS-13]', async () => {
    const uow = new UnidadDeTrabajoPg(pool);
    const nombre = `${marca()} commit`;
    const id = await uow.ejecutar((tx) => insertarCategoria(clienteDe(tx), nombre));
    const r = await pool.query('select nombre from public.categoria_servicio where id_categoria = $1', [id]);
    expect(r.rows[0]?.nombre).toBe(nombre);
  });

  it('PR-13-019 · un error dentro de la transacción hace rollback y no deja la fila [RS-13]', async () => {
    const uow = new UnidadDeTrabajoPg(pool);
    const nombre = `${marca()} rollback`;
    let id = '';
    await expect(
      uow.ejecutar(async (tx) => {
        id = await insertarCategoria(clienteDe(tx), nombre);
        throw new Conflicto('fallo a propósito', 'prueba');
      }),
    ).rejects.toMatchObject({ codigo: 'prueba' });
    const r = await pool.query('select count(*)::int as n from public.categoria_servicio where id_categoria = $1', [id]);
    expect(r.rows[0]?.n).toBe(0);
  });

  it('PR-13-020 · un 23505 real se traduce a Conflicto "duplicado" sin el texto de PostgreSQL [RS-22, RS-13]', async () => {
    const uow = new UnidadDeTrabajoPg(pool);
    const nombre = `${marca()} duplicado`;
    await uow.ejecutar((tx) => insertarCategoria(clienteDe(tx), nombre));
    let error: unknown;
    try {
      await uow.ejecutar((tx) => insertarCategoria(clienteDe(tx), nombre));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Conflicto);
    expect((error as Conflicto).codigo).toBe('duplicado');
    expect((error as Conflicto).message).not.toMatch(/categoria_servicio|nombre_key|duplicate key/);
  });

  it('PR-13-021 · un CHECK real (precio negativo) y un uuid inválido se traducen a 400 [RS-08]', async () => {
    const uow = new UnidadDeTrabajoPg(pool);
    let check: unknown;
    try {
      await uow.ejecutar((tx) => insertarCategoria(clienteDe(tx), `${marca()} negativo`, '-1.00'));
    } catch (e) {
      check = e;
    }
    expect(check).toBeInstanceOf(ErrorValidacion);
    expect((check as ErrorValidacion).codigo).toBe('restriccion_incumplida');

    let uuid: unknown;
    try {
      await pool.query('select 1 from public.categoria_servicio where id_categoria = $1', ['no-es-uuid']);
    } catch (e) {
      uuid = traducirErrorPg(e);
    }
    expect((uuid as ErrorValidacion).codigo).toBe('formato_invalido');
  });

  it('PR-13-022 · una sentencia que supera statement_timeout se cancela y responde 503 [RS-22]', async () => {
    const lento = crearPool({ url: config.bd.url, caRuta: config.bd.caRuta, tamano: 1, statementTimeoutMs: 300, logger: loggerNulo });
    try {
      let error: unknown;
      try {
        await lento.query('select pg_sleep(2)');
      } catch (e) {
        error = traducirErrorPg(e);
      }
      expect(error).toBeInstanceOf(ServicioExternoNoDisponible);
      expect((error as ServicioExternoNoDisponible).codigo).toBe('bd_tiempo_agotado');
    } finally {
      await lento.end();
    }
  });

  it('PR-13-023 · un campo cifrado se guarda como v1:… sin el texto claro y se recupera igual [S10, RS-15]', async () => {
    const cifrador = new CifradorCampos(config.cifradoLlave);
    const claro = 'CANARIO-dato-restringido-001';
    const id = await insertarCategoria(pool, `${marca()} cifrado`);
    await pool.query('update public.categoria_servicio set descripcion = $1 where id_categoria = $2', [
      cifrador.cifrar(claro, 'categoria_servicio.descripcion'), id,
    ]);
    const crudo = await pool.query<{ descripcion: string }>('select descripcion from public.categoria_servicio where id_categoria = $1', [id]);
    const guardado = crudo.rows[0]?.descripcion ?? '';
    expect(CifradorCampos.estaCifrado(guardado)).toBe(true);
    expect(guardado).not.toContain('CANARIO');
    expect(cifrador.descifrar(guardado, 'categoria_servicio.descripcion')).toBe(claro);
  });
});
