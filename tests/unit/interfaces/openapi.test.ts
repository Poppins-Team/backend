import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { textoOpenApi } from '../../../scripts/support/openapi.js';
import { generarDocumentoOpenApi } from '../../../src/interfaces/http/openapi/document.js';

describe('openapi', () => {
  it('PR-12-018 · docs/openapi.yaml está al día con los esquemas zod (correr npm run openapi si falla) [Q4]', () => {
    const enDisco = fs.readFileSync('docs/openapi.yaml', 'utf8').replace(/\r\n/g, '\n');
    expect(enDisco).toBe(textoOpenApi());
  });

  it('PR-12-019 · el documento es OpenAPI 3.1 con /salud y /salud/listo y el esquema de error uniforme [Q4, Q6]', () => {
    const doc = generarDocumentoOpenApi() as {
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
