import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { openApiText } from '../../../scripts/support/openapi.js';
import { generateOpenApiDocument } from '../../../src/interfaces/http/openapi/document.js';

/** Todos los `$ref` de un documento, con el camino donde aparecen. */
function refsOf(node: unknown, where = '#'): { ref: string; where: string }[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => refsOf(n, `${where}/${i}`));
  if (node === null || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, value]) => (key === '$ref' && typeof value === 'string'
    ? [{ ref: value, where }] : refsOf(value, `${where}/${key}`)));
}

/** Resuelve un `$ref` local (`#/a/b`) dentro del documento; undefined si no existe. */
function resolveRef(doc: unknown, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  return ref.slice(2).split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>((current, key) => (current !== null && typeof current === 'object' ? (current as Record<string, unknown>)[key] : undefined), doc);
}

describe('openapi', () => {
  it('PR-130-001 · PB-52 · ningún $ref de docs/openapi.yaml apunta a algo inexistente (ni a #/$defs, que el documento no tiene) [B0, BE-001]', () => {
    const doc = parse(fs.readFileSync('docs/openapi.yaml', 'utf8')) as Record<string, unknown>;
    const refs = refsOf(doc);
    expect(refs.length).toBeGreaterThan(50);
    expect(refs.filter((r) => resolveRef(doc, r.ref) === undefined).map((r) => `${r.where} → ${r.ref}`)).toEqual([]);
    expect(JSON.stringify(doc)).not.toContain('#/$defs/');
    // Y el documento generado en memoria cumple lo mismo (no solo el archivo).
    const generated = generateOpenApiDocument();
    expect(refsOf(generated).filter((r) => resolveRef(generated, r.ref) === undefined)).toEqual([]);
  });

  it('PR-12-018 · docs/openapi.yaml está al día con los esquemas zod (correr npm run openapi si falla) [Q4]', () => {
    const onDisk = fs.readFileSync('docs/openapi.yaml', 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk).toBe(openApiText());
  });

  it('PR-12-019 · el documento es OpenAPI 3.1 con /salud y /salud/listo y el esquema de error uniforme [Q4, Q6]', () => {
    const doc = generateOpenApiDocument() as {
      openapi: string;
      paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
      components: { schemas: Record<string, { required?: string[]; properties?: Record<string, { required?: string[] }> }> };
    };
    expect(doc.openapi).toBe('3.1.0');
    // Desde CP2.3 hay más rutas: la correspondencia exacta rutas ↔ OpenAPI la verifica PR-23-001.
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(['/salud', '/salud/listo']));
    expect(Object.keys(doc.paths['/salud/listo']!.get!.responses)).toContain('503');
    expect(doc.components.schemas.Error?.properties?.error?.required).toEqual(['codigo', 'mensaje', 'referencia']);
  });
});
