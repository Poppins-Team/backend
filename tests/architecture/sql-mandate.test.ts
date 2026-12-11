import { describe, expect, it, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { extractSchemaTables, extractWrites, extractMandate, containsSql, mandateViolations } from '../support/architecture/sql-scanner.js';
import { TABLE_OWNERS, MODULES } from '../../src/composition/table-owners.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

const SCHEMA_PATH = path.resolve(ROOT, 'db/reference/poppins_schema.sql');
let sqlSchema = '';

beforeEach(() => {
  if (fs.existsSync(SCHEMA_PATH)) {
    sqlSchema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  }
});

describe('mandato-sql', () => {
  it('PR-11-004 · el mapa de dueños cubre exactamente las 34 tablas del esquema, las de public que crean las migraciones (sector y ajuste_financiero, BACKEND-3) y las 7 de interno [A3]', () => {
    expect(sqlSchema, 'no se pudo leer db/reference/poppins_schema.sql').not.toBe('');

    const tablesSchema = extractSchemaTables(sqlSchema);
    const keysWithoutInternal = Object.keys(TABLE_OWNERS).filter(k => !k.startsWith('interno.')).sort();
    const keysWithInternal = Object.keys(TABLE_OWNERS).filter(k => k.startsWith('interno.')).sort();

    expect(tablesSchema).toHaveLength(34);
    // Tablas de public que agregan las migraciones (BACKEND-3: M-022 sector, M-023 ajuste_financiero).
    const migrationsDir = path.resolve(ROOT, 'db/migrations');
    const fromMigrations = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'))
      .flatMap((f) => [...fs.readFileSync(path.join(migrationsDir, f), 'utf8').matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]!));
    expect(fromMigrations).toEqual(['sector', 'ajuste_financiero']);
    expect(keysWithoutInternal).toEqual([...tablesSchema, ...fromMigrations].sort());
    expect(keysWithInternal).toEqual(['interno.consentimiento', 'interno.dispositivo', 'interno.idempotencia', 'interno.intento_pago', 'interno.outbox', 'interno.parametro', 'interno.pasarela_simulada'].sort());

    const usedModules = new Set(Object.values(TABLE_OWNERS).map(d => d.module));
    for (const m of usedModules) {
      expect(MODULES).toContain(m);
    }
  });

  it('PR-11-005 · ningún repositorio escribe en una tabla de otro módulo [A3]', () => {
    const violations: unknown[] = [];
    const repositoriesDir = path.join(ROOT, 'src', 'infrastructure', 'repositories');

    if (fs.existsSync(repositoriesDir)) {
      const modules = fs.readdirSync(repositoriesDir);
      for (const module of modules) {
        const moduleDir = path.join(repositoriesDir, module);
        if (!fs.statSync(moduleDir).isDirectory()) continue;

        const files = fs.readdirSync(moduleDir, { recursive: true }) as string[];
        for (const file of files) {
          if (!file.endsWith('.pg.ts')) continue;

          const content = fs.readFileSync(path.join(moduleDir, file), 'utf8');
          const writes = extractWrites(content);

          if (!(MODULES as readonly string[]).includes(module)) {
            violations.push({ file, reason: `carpeta de módulo desconocida: ${module}` });
          }
          for (const write of writes) {
            const owner = TABLE_OWNERS[write.table];
            if (!owner) {
              violations.push({ file, write, reason: 'tabla fuera del mapa de dueños' });
            } else if (owner.module !== module) {
              violations.push({ file, write, owner: owner.module });
            }
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('PR-11-006 · cada repositorio declara su mandato; los I no actualizan ni borran y los L no escriben [A4]', () => {
    const violations: unknown[] = [];
    const repositoriesDir = path.join(ROOT, 'src', 'infrastructure', 'repositories');

    if (fs.existsSync(repositoriesDir)) {
      const modules = fs.readdirSync(repositoriesDir);
      for (const module of modules) {
        const moduleDir = path.join(repositoriesDir, module);
        if (!fs.statSync(moduleDir).isDirectory()) continue;

        const files = fs.readdirSync(moduleDir, { recursive: true }) as string[];
        for (const file of files) {
          if (!file.endsWith('.pg.ts')) continue;

          const content = fs.readFileSync(path.join(moduleDir, file), 'utf8');
          const mandate = extractMandate(content);
          if (mandate === null) {
            violations.push({ file, reason: 'mandato no declarado' });
            continue;
          }

          const fileViolations = mandateViolations(mandate, extractWrites(content));
          if (fileViolations.length > 0) {
            violations.push({ file, mandate, violations: fileViolations });
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('PR-11-007 · no hay SQL fuera de infraestructura/repositorios [A5]', () => {
    const srcDir = path.join(ROOT, 'src');
    const reposDir = path.join(ROOT, 'src', 'infrastructure', 'repositories');

    const violations: string[] = [];
    if (!fs.existsSync(srcDir)) return;

    const entries = fs.readdirSync(srcDir, { recursive: true }) as string[];

    for (const entry of entries) {
      const fullPath = path.join(srcDir, entry);
      const stat = fs.statSync(fullPath);

      if (!stat.isFile() || !entry.endsWith('.ts')) continue;
      if (fullPath.startsWith(reposDir)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      if (containsSql(content)) {
        violations.push(entry);
      }
    }

    expect(violations).toEqual([]);
  });
});
