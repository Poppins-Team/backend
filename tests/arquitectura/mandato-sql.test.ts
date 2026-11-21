import { describe, expect, it, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { extraerTablasDelEsquema, extraerEscrituras, extraerMandato, contieneSql, incumplimientosMandato } from '../apoyo/arquitectura/escaner-sql.js';
import { DUENOS_TABLAS, MODULOS } from '../../src/composicion/duenos-tablas.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

const SCHEMA_PATH = path.resolve(ROOT, 'db/referencia/poppins_schema.sql');
let esquemaSQL = '';

beforeEach(() => {
  if (fs.existsSync(SCHEMA_PATH)) {
    esquemaSQL = fs.readFileSync(SCHEMA_PATH, 'utf8');
  }
});

describe('mandato-sql', () => {
  it('PR-11-004 · el mapa de dueños cubre exactamente las 34 tablas del esquema y las 4 de interno [A3]', () => {
    expect(esquemaSQL, 'no se pudo leer db/referencia/poppins_schema.sql').not.toBe('');

    const tablasSchema = extraerTablasDelEsquema(esquemaSQL);
    const clavesSinInterno = Object.keys(DUENOS_TABLAS).filter(k => !k.startsWith('interno.')).sort();
    const clavesConInterno = Object.keys(DUENOS_TABLAS).filter(k => k.startsWith('interno.')).sort();

    expect(tablasSchema).toHaveLength(34);
    expect(clavesSinInterno).toEqual([...tablasSchema].sort());
    expect(clavesConInterno).toEqual(['interno.consentimiento', 'interno.idempotencia', 'interno.intento_pago', 'interno.outbox']);

    const modulosUsados = new Set(Object.values(DUENOS_TABLAS).map(d => d.modulo));
    for (const m of modulosUsados) {
      expect(MODULOS).toContain(m);
    }
  });

  it('PR-11-005 · ningún repositorio escribe en una tabla de otro módulo [A3]', () => {
    const violations: unknown[] = [];
    const repositoriosDir = path.join(ROOT, 'src', 'infraestructura', 'repositorios');

    if (fs.existsSync(repositoriosDir)) {
      const modulos = fs.readdirSync(repositoriosDir);
      for (const modulo of modulos) {
        const moduloDir = path.join(repositoriosDir, modulo);
        if (!fs.statSync(moduloDir).isDirectory()) continue;

        const archivos = fs.readdirSync(moduloDir, { recursive: true }) as string[];
        for (const archivo of archivos) {
          if (!archivo.endsWith('.pg.ts')) continue;

          const contenido = fs.readFileSync(path.join(moduloDir, archivo), 'utf8');
          const escrituras = extraerEscrituras(contenido);

          if (!(MODULOS as readonly string[]).includes(modulo)) {
            violations.push({ archivo, motivo: `carpeta de módulo desconocida: ${modulo}` });
          }
          for (const escritura of escrituras) {
            const dueño = DUENOS_TABLAS[escritura.tabla];
            if (!dueño) {
              violations.push({ archivo, escritura, motivo: 'tabla fuera del mapa de dueños' });
            } else if (dueño.modulo !== modulo) {
              violations.push({ archivo, escritura, dueño: dueño.modulo });
            }
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('PR-11-006 · cada repositorio declara su mandato; los I no actualizan ni borran y los L no escriben [A4]', () => {
    const violations: unknown[] = [];
    const repositoriosDir = path.join(ROOT, 'src', 'infraestructura', 'repositorios');

    if (fs.existsSync(repositoriosDir)) {
      const modulos = fs.readdirSync(repositoriosDir);
      for (const modulo of modulos) {
        const moduloDir = path.join(repositoriosDir, modulo);
        if (!fs.statSync(moduloDir).isDirectory()) continue;

        const archivos = fs.readdirSync(moduloDir, { recursive: true }) as string[];
        for (const archivo of archivos) {
          if (!archivo.endsWith('.pg.ts')) continue;

          const contenido = fs.readFileSync(path.join(moduloDir, archivo), 'utf8');
          const mandato = extraerMandato(contenido);
          if (mandato === null) {
            violations.push({ archivo, motivo: 'mandato no declarado' });
            continue;
          }

          const incumplimientos = incumplimientosMandato(mandato, extraerEscrituras(contenido));
          if (incumplimientos.length > 0) {
            violations.push({ archivo, mandato, incumplimientos });
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('PR-11-007 · no hay SQL fuera de infraestructura/repositorios [A5]', () => {
    const srcDir = path.join(ROOT, 'src');
    const reposDir = path.join(ROOT, 'src', 'infraestructura', 'repositorios');

    const violations: string[] = [];
    if (!fs.existsSync(srcDir)) return;

    const entries = fs.readdirSync(srcDir, { recursive: true }) as string[];

    for (const entry of entries) {
      const fullPath = path.join(srcDir, entry);
      const stat = fs.statSync(fullPath);

      if (!stat.isFile() || !entry.endsWith('.ts')) continue;
      if (fullPath.startsWith(reposDir)) continue;

      const contenido = fs.readFileSync(fullPath, 'utf8');
      if (contieneSql(contenido)) {
        violations.push(entry);
      }
    }

    expect(violations).toEqual([]);
  });
});
