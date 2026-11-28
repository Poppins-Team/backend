import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REQUISITOS, trazabilidad } from '../../../scripts/support/requirements.js';
import { regenerarMatriz } from '../../../scripts/support/test-record.js';
import { listarArchivosTs } from '../../support/architecture/files.js';

/** Trazabilidad de requisitos (CP9.1, Q5). */
const ids = REQUISITOS.map((r) => r.id);
const range = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`);

describe('trazabilidad de requisitos (CP9.1)', () => {
  it('PR-91-001 · el catálogo tiene RF-01…13, RNF-01, RD-03 y RS-01…28 sin repetidos; los que no son del backend llevan su motivo o su métrica [Q5, CP9.1]', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...range('RF', 13), 'RNF-01', 'RD-03', ...range('RS', 28)]);
    const notBackend = REQUISITOS.filter((r) => r.alcance.tipo !== 'backend').map((r) => r.id);
    expect(notBackend).toEqual(['RS-25', 'RS-26', 'RS-27', 'RS-28']);
    for (const r of REQUISITOS) {
      expect(r.nombre.length, r.id).toBeGreaterThan(3);
      if (r.alcance.tipo === 'fuera') expect(r.alcance.motivo.length, r.id).toBeGreaterThan(5);
    }
  });

  it('PR-91-002 · Q5: un requisito del backend sin una prueba que pase queda faltante, una prueba que falla no cuenta y RS-26 depende de que S20 esté en verde [Q5]', () => {
    const backend = REQUISITOS.filter((r) => r.alcance.tipo === 'backend').map((r) => r.id);
    const all = [{ id: 'PR-00-001', etiquetas: backend, estado: 'passed' }];
    expect(trazabilidad(all, new Set(['S20']))).toEqual({ cubiertos: [...backend, 'RS-26'], faltantes: [], metricasPendientes: [] });

    const withoutRf01 = [{ id: 'PR-00-001', etiquetas: backend.filter((r) => r !== 'RF-01'), estado: 'passed' }, { id: 'PR-00-002', etiquetas: ['RF-01'], estado: 'failed' }];
    const t = trazabilidad(withoutRf01, new Set());
    expect(t.faltantes).toEqual(['RF-01']);
    expect(t.metricasPendientes).toEqual(['RS-26']);
  });

  it('PR-91-003 · la matriz lista los requisitos sin prueba (❌), los medidos por una métrica y los de fuera de la orden con su motivo, y suma las etiquetas nuevas de la corrida actual [Q5, §8.3]', () => {
    const markdown = `## Matriz requisito → pruebas

| Requisito | Pruebas | Estado |
|---|---|---|

## Registro por checkpoint

### CP2.4 — Registro · sobre abc · 2026-11-22 · corrida —

| ID | Tipo | Qué verifica | Requisitos | Archivo | Resultado | Duración |
|---|---|---|---|---|---|---|
| PR-24-013 | integracion | registro de hogar | CP2.4, RN-14 | tests/integration/identity/registration.test.ts | ✅ pasa | 10 ms |
`;
    const matrix = regenerarMatriz(markdown, [{ id: 'PR-24-013', etiquetas: ['RF-01', 'CP2.4', 'RN-14'], estado: 'passed' }]);
    expect(matrix).toContain('| RF-01 | PR-24-013 | ✅ |');
    expect(matrix).toContain('| RF-02 | — | ❌ sin prueba |');
    expect(matrix).toMatch(/\| RS-26 \| métrica S20: .+ \| ✅ \|/);
    expect(matrix).toMatch(/\| RS-28 \| — \(fuera de esta orden: no aplica al backend: app móvil \(frontend\)\) \| ➖ \|/);
    // Los requisitos van en el orden del catálogo: RF, RNF, RD y RS.
    expect(matrix.indexOf('| RF-13 |')).toBeLessThan(matrix.indexOf('| RNF-01 |'));
    expect(matrix.indexOf('| RD-03 |')).toBeLessThan(matrix.indexOf('| RS-01 |'));
  });

  it('PR-91-004 · en la batería, cada requisito del catálogo que aplica al backend aparece en los corchetes de al menos una prueba [Q5, CP9.1]', () => {
    const files = listarArchivosTs(path.join(process.cwd(), 'tests')).filter((f) => f.endsWith('.test.ts'));
    const tags = new Set<string>();
    for (const f of files) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/it\(\s*'PR-\d{2,3}-\d{3} · [^']*\[([^\]]+)\]'/g)) {
        for (const t of (m[1] ?? '').split(',')) tags.add(t.trim());
      }
    }
    const missing = REQUISITOS.filter((r) => r.alcance.tipo === 'backend' && !tags.has(r.id)).map((r) => r.id);
    expect(missing).toEqual([]);
  });
});
