import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { v1Routes } from '../../../src/interfaces/http/routes/v1/index.js';
import { fakeCases } from '../../support/doubles/fake-cases.js';

/** CO-10 (OC-1): cierre de la orden de cambio. El contrato publicado y la trazabilidad con el Project Plan. */
const read = (file: string) => fs.readFileSync(file, 'utf8');
const routes = v1Routes(fakeCases('notFound'));
const guide = read('docs/client-guide.md');
const openapi = read('docs/openapi.yaml');

/** `/hogar/reservas/:id/pago` → `/hogar/reservas/{id}/pago`, como se escribe en el OpenAPI y en la guía. */
const asDocumented = (routePath: string) => routePath.replace(/:([A-Za-z_]+)/g, '{$1}');
const inRouter = (method: string, docPath: string) => routes.some((r) => r.method.toUpperCase() === method && asDocumented(r.path) === docPath);
const inOpenApi = (method: string, docPath: string) => {
  const start = openapi.indexOf(`\n  ${docPath}:\n`);
  if (start === -1) return false;
  const rest = openapi.slice(start + 1);
  const end = rest.slice(1).search(/\n {2}\/\S*:\n/);
  const block = end === -1 ? rest : rest.slice(0, end + 1);
  return new RegExp(`\\n {4}${method.toLowerCase()}:\\n`).test(block);
};

function annexD(): string {
  const start = guide.indexOf('## Anexo D');
  expect(start, 'falta el Anexo D en docs/client-guide.md').toBeGreaterThan(-1);
  const rest = guide.slice(start);
  const next = rest.slice(3).search(/\n## /);
  return next === -1 ? rest : rest.slice(0, next + 3);
}

describe('cierre de la OC-1 (CO-10)', () => {
  it('PR-110-001 · el Anexo D de la guía de clientes nombra los 17 repositorios de la app y cada ruta que cita existe en el router con ese método [CO-10, 1.4.3.1, 1.4.3.14]', () => {
    const repositories = [
      'AuthRepository', 'CategoriaRepository', 'DireccionRepository', 'SolicitudRepository', 'OfertaRepository', 'EmpresaRepository',
      'DisponibilidadRepository', 'ReservaRepository', 'PagoRepository', 'ResenaRepository', 'SoporteRepository', 'NotificacionRepository',
      'CuentaRepository', 'DispositivoRepository', 'AsignacionRepository', 'UbicacionRepository / SeguimientoRepository', 'GeocodificacionRepository',
    ];
    const section = annexD();
    const rows = section.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Repositorio') && !line.startsWith('|---'));
    expect(rows).toHaveLength(repositories.length);
    for (const name of repositories) {
      const row = rows.find((line) => line.startsWith(`| ${name} |`));
      expect(row, `el Anexo D no tiene la fila de ${name}`).toBeDefined();
    }
    let cited = 0;
    for (const m of section.matchAll(/\b(GET|POST|PATCH|PUT|DELETE)\s+`?(\/[a-z][^\s`?),]*)/g)) {
      cited++;
      expect(inRouter(m[1]!, m[2]!), `Anexo D: ${m[1]} ${m[2]} no existe en el router`).toBe(true);
    }
    expect(cited).toBeGreaterThan(25);
  });

  it('PR-110-002 · las rutas nuevas o modificadas del Anexo A de la orden existen en el router, en el OpenAPI y en la guía de clientes [CO-10, Q4, 1.4.3.1, 1.4.3.14]', () => {
    const annexA: [string, string][] = [
      ['GET', '/yo'], ['PATCH', '/personal/disponibilidad'],
      ['POST', '/personal/asignaciones/{id}/registrar-llegada'], ['POST', '/personal/asignaciones/{id}/iniciar-limpieza'],
      ['POST', '/personal/asignaciones/{id}/completar'], ['GET', '/hogar/empresas/destacadas'], ['GET', '/hogar/pagos'],
      ['GET', '/admin/reservas'], ['GET', '/admin/reservas/{id}'], ['GET', '/admin/configuracion'], ['PATCH', '/admin/configuracion'],
      ['POST', '/dispositivos'], ['DELETE', '/dispositivos/{token}'], ['POST', '/hogar/direcciones'], ['PATCH', '/hogar/direcciones/{id}'],
      ['GET', '/hogar/geocodificacion/inversa'],
    ];
    for (const [method, docPath] of annexA) {
      expect(inRouter(method, docPath), `${method} ${docPath} no está en el router`).toBe(true);
      expect(inOpenApi(method, docPath), `${method} ${docPath} no está en docs/openapi.yaml`).toBe(true);
      expect(guide.includes(docPath), `${docPath} no se nombra en docs/client-guide.md`).toBe(true);
    }
  });

  /** Tarea del Project Plan → pruebas que la cubren. Las tareas sin nombre en la orden se asignan por el módulo que la orden les da. */
  const planTasks: Record<string, string[]> = {
    '1.4.3.1': ['PR-32-001', 'PR-91-005', 'PR-103-001', 'PR-106-014', 'PR-108-004', 'PR-110-001', 'PR-110-002'],
    '1.4.3.2': ['PR-21-001', 'PR-22-001'],
    '1.4.3.3': ['PR-102-001', 'PR-24-001'],
    '1.4.3.4': ['PR-102-004', 'PR-41-001'],
    '1.4.3.5': ['PR-31-001', 'PR-103-001'],
    '1.4.3.6': ['PR-33-001', 'PR-82-001'],
    '1.4.3.7': ['PR-34-001', 'PR-101-001', 'PR-63-001'],
    '1.4.3.8': ['PR-44-001', 'PR-108-002', 'PR-108-008'],
    '1.4.3.9': ['PR-73-001', 'PR-72-001'],
    '1.4.3.10': ['PR-71-001', 'PR-106-017', 'PR-107-006', 'PR-107-007'],
    '1.4.3.11': ['PR-81-001', 'PR-22-001'],
    '1.4.3.12': ['PR-102-001', 'PR-51-001', 'PR-64-001'],
    '1.4.3.13': ['PR-82-004', 'PR-82-005'],
    '1.4.3.14': ['PR-91-005', 'PR-110-001', 'PR-110-002'],
    '1.4.5.1': ['PR-61-001'],
    '1.4.5.2': ['PR-62-001'],
    '1.4.5.3': ['PR-105-001', 'PR-105-005'],
    '1.4.5.4': ['PR-104-003', 'PR-104-001'],
    '1.4.5.5': ['PR-63-001'],
    '1.4.5.6': ['PR-65-001'],
  };

  function testIds(dir: string): Set<string> {
    const found = new Set<string>();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) for (const id of testIds(full)) found.add(id);
      else if (entry.name.endsWith('.test.ts')) for (const m of read(full).matchAll(/\b(PR-\d{2,3}-\d{3}) ·/g)) found.add(m[1]!);
    }
    return found;
  }

  it('PR-110-003 · cada una de las 20 tareas de 1.4.3 y 1.4.5 del Project Plan tiene al menos una prueba que existe en la batería [CO-10, 1.4.3.1, 1.4.3.2, 1.4.3.3, 1.4.3.4, 1.4.3.5, 1.4.3.6, 1.4.3.7, 1.4.3.8, 1.4.3.9, 1.4.3.10, 1.4.3.11, 1.4.3.12, 1.4.3.13, 1.4.3.14, 1.4.5.1, 1.4.5.2, 1.4.5.3, 1.4.5.4, 1.4.5.5, 1.4.5.6]', () => {
    expect(Object.keys(planTasks)).toHaveLength(20);
    const existing = testIds('tests');
    for (const [task, ids] of Object.entries(planTasks)) {
      expect(ids.length, `la tarea ${task} no tiene pruebas`).toBeGreaterThan(0);
      for (const id of ids) expect(existing.has(id), `${task}: la prueba ${id} no existe`).toBe(true);
    }
  });
});
