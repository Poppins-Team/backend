import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NIVELES_ADMIN, ROLES } from '../../../src/dominio/identidad/roles.js';

/** Values of `create type public.<name> as enum (...)` in the reference schema. */
function readSchemaEnum(name: string): string[] {
  const schema = fs.readFileSync('db/referencia/poppins_schema.sql', 'utf8');
  const match = new RegExp(`create type public\\.${name}\\s+as enum \\(([^)]*)\\)`, 'i').exec(schema);
  if (!match?.[1]) throw new Error(`enum ${name} not found in the schema`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('roles', () => {
  it('PR-14-027 · los niveles de administrador coinciden con el enum nivel_permiso_admin más superadmin (M-002) [D-20, D-21]', () => {
    const schemaLevels = readSchemaEnum('nivel_permiso_admin');
    expect([...NIVELES_ADMIN].sort()).toEqual([...schemaLevels, 'superadmin'].sort());
    expect(ROLES).toEqual(['hogar', 'responsable', 'personal', 'administrador']);
  });
});
