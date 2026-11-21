import { describe, expect, it } from 'vitest';
import { extraerTablasDelEsquema, extraerEscrituras, extraerMandato, contieneSql, incumplimientosMandato } from '../support/architecture/sql-scanner.js';

describe('escaner-sql', () => {
  it('PR-11-008 · el escáner extrae las tablas de create table con y sin esquema [A3]', () => {
    const sql = `
      CREATE TABLE public.usuario (id uuid);
      create table "empresa" (id uuid);
      CREATE TABLE IF NOT EXISTS public.reserva (id uuid);
    `;
    const tablas = extraerTablasDelEsquema(sql);
    expect(tablas).toContain('usuario');
    expect(tablas).toContain('empresa');
    expect(tablas).toContain('reserva');
  });

  it('PR-11-009 · el escáner detecta insert, update y delete con esquema public e interno [A3, A4]', () => {
    const code = `
      await db.query('insert into public.reserva (id) values ($1)', [id]);
      await db.query('update interno.outbox set estado = $1', ['ok']);
      await db.query('DELETE FROM "cupo" WHERE id = $1', [id]);
    `;
    const escrituras = extraerEscrituras(code);
    expect(escrituras).toContainEqual({ operacion: 'insert', tabla: 'reserva' });
    expect(escrituras).toContainEqual({ operacion: 'update', tabla: 'interno.outbox' });
    expect(escrituras).toContainEqual({ operacion: 'delete', tabla: 'cupo' });
  });

  it('PR-11-010 · un repositorio I con UPDATE y uno L con INSERT se reportan como incumplimiento [A4]', () => {
    const codeI = "export const MANDATO = 'I'; await db.query('update reserva set x = 1');";
    const mandatoI = extraerMandato(codeI);
    const escriturasI = extraerEscrituras(codeI);
    expect(mandatoI).toBe('I');
    expect(incumplimientosMandato('I', escriturasI)).toEqual([{ operacion: 'update', tabla: 'reserva' }]);

    const codeL = "export const MANDATO = 'L'; await db.query('insert into reserva values (1)');";
    const mandatoL = extraerMandato(codeL);
    const escriturasL = extraerEscrituras(codeL);
    expect(mandatoL).toBe('L');
    expect(incumplimientosMandato('L', escriturasL)).toEqual([{ operacion: 'insert', tabla: 'reserva' }]);
  });

  it('PR-11-011 · contieneSql detecta SQL en un controlador y no confunde texto normal [A5]', () => {
    expect(contieneSql("const q = 'select id from reserva where id = $1'")).toBe(true);
    expect(contieneSql("'Selecciona una fecha desde el calendario'")).toBe(false);
    expect(contieneSql("'update the docs'")).toBe(false);
  });

  it('PR-11-012 · extraerMandato lee el mandato declarado y devuelve null si falta [A4]', () => {
    expect(extraerMandato("export const MANDATO = 'LE'")).toBe('LE');
    expect(extraerMandato("export const MANDATO: Mandato = 'I'")).toBe('I');
    expect(extraerMandato("const x = 1;")).toBeNull();
  });
});
