import { describe, expect, it } from 'vitest';
import { extractSchemaTables, extractWrites, extractMandate, containsSql, mandateViolations } from '../support/architecture/sql-scanner.js';

describe('escaner-sql', () => {
  it('PR-11-008 · el escáner extrae las tablas de create table con y sin esquema [A3]', () => {
    const sql = `
      CREATE TABLE public.usuario (id uuid);
      create table "empresa" (id uuid);
      CREATE TABLE IF NOT EXISTS public.reserva (id uuid);
    `;
    const tables = extractSchemaTables(sql);
    expect(tables).toContain('usuario');
    expect(tables).toContain('empresa');
    expect(tables).toContain('reserva');
  });

  it('PR-11-009 · el escáner detecta insert, update y delete con esquema public e interno [A3, A4]', () => {
    const code = `
      await db.query('insert into public.reserva (id) values ($1)', [id]);
      await db.query('update interno.outbox set estado = $1', ['ok']);
      await db.query('DELETE FROM "cupo" WHERE id = $1', [id]);
    `;
    const writes = extractWrites(code);
    expect(writes).toContainEqual({ operation: 'insert', table: 'reserva' });
    expect(writes).toContainEqual({ operation: 'update', table: 'interno.outbox' });
    expect(writes).toContainEqual({ operation: 'delete', table: 'cupo' });
  });

  it('PR-11-010 · un repositorio I con UPDATE y uno L con INSERT se reportan como incumplimiento [A4]', () => {
    const codeI = "export const MANDATE = 'I'; await db.query('update reserva set x = 1');";
    const mandateI = extractMandate(codeI);
    const writesI = extractWrites(codeI);
    expect(mandateI).toBe('I');
    expect(mandateViolations('I', writesI)).toEqual([{ operation: 'update', table: 'reserva' }]);

    const codeL = "export const MANDATE = 'L'; await db.query('insert into reserva values (1)');";
    const mandateL = extractMandate(codeL);
    const writesL = extractWrites(codeL);
    expect(mandateL).toBe('L');
    expect(mandateViolations('L', writesL)).toEqual([{ operation: 'insert', table: 'reserva' }]);
  });

  it('PR-11-011 · contieneSql detecta SQL en un controlador y no confunde texto normal [A5]', () => {
    expect(containsSql("const q = 'select id from reserva where id = $1'")).toBe(true);
    expect(containsSql("'Selecciona una fecha desde el calendario'")).toBe(false);
    expect(containsSql("'update the docs'")).toBe(false);
  });

  it('PR-11-012 · extraerMandato lee el mandato declarado y devuelve null si falta [A4]', () => {
    expect(extractMandate("export const MANDATE = 'LE'")).toBe('LE');
    expect(extractMandate("export const MANDATE: Mandate = 'I'")).toBe('I');
    expect(extractMandate("const x = 1;")).toBeNull();
  });
});
