import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  cpToDigits,
  buildSection,
  regenerateMatrix,
  regenerateHeader,
} from '../../../scripts/support/test-record.js';
import { readReport } from '../../../scripts/support/vitest-json.js';

describe('PR-11 — Pruebas de scripts de apoyo y registro', () => {
  it('PR-11-018 · record-tests arma la sección con filas ordenadas, tipo por carpeta y resultado [§8.3]', () => {
    const tests = [
      {
        id: 'PR-11-002',
        descripcion: 'prueba api',
        etiquetas: ['S1'],
        archivo: 'tests/api/auth.test.ts',
        estado: 'passed' as const,
        duracionMs: 120,
      },
      {
        id: 'PR-11-001',
        descripcion: 'prueba unitaria',
        etiquetas: ['A1'],
        archivo: 'tests/unit/domain.test.ts',
        estado: 'failed' as const,
        duracionMs: 50,
      },
    ];

    const section = buildSection(
      'CP1.1',
      'Titulo de prueba',
      'abc1234',
      '2026-11-21',
      'corrida-1',
      tests,
      'ninguno',
      '—',
      'ninguno'
    );

    expect(section).toContain('### CP1.1 — Titulo de prueba');
    const idx1 = section.indexOf('PR-11-001');
    const idx2 = section.indexOf('PR-11-002');
    expect(idx1).toBeLessThan(idx2);

    expect(section).toContain('| unitaria |');
    expect(section).toContain('| api |');
    expect(section).toContain('❌ falla');
    expect(section).toContain('✅ pasa');
  });

  it('PR-11-019 · la matriz se regenera con todas las secciones y respeta las notas de re-prueba [§8.3]', () => {
    const markdownOriginal = `
Resumen: 1 pruebas · 0 pasan · 0 defectos · cobertura — % líneas
Última actualización: CP0 · sobre abc · 2026-11-20

## Matriz requisito → pruebas

| Requisito | Pruebas | Estado |
|---|---|---|
| RS-01 | PR-11-001 | ❌ |

## Registro por checkpoint

### CP1.1 — Test · sobre abc · 2026-11-20 · corrida —

| ID | Tipo | Qué verifica | Requisitos | Archivo | Resultado | Duración |
|---|---|---|---|---|---|---|
| PR-11-001 | unitaria | desc | RS-01 | tests/unit/a.test.ts | ❌ falla | 10 ms |

**Defectos encontrados y corregidos:** ninguno
**Métricas del checkpoint:** —
**Datos de prueba que quedaron:** ninguno

- PR-11-001 ✅ resuelto con nota de re-prueba
`;

    const regeneratedMatrix = regenerateMatrix(markdownOriginal);
    expect(regeneratedMatrix).toContain('| RS-01 | PR-11-001 | ✅ |');
    expect(regeneratedMatrix).toContain('### CP1.1 — Test');

    const withHeader = regenerateHeader(regeneratedMatrix, 'CP1.1', 'def5678', '2026-11-21');
    expect(withHeader).toMatch(/^Resumen: 1 pruebas · 1 pasan · 0 defectos encontrados y corregidos · cobertura .+ % líneas$/m);
    expect(withHeader).toContain('Última actualización: CP1.1 · sobre def5678 · 2026-11-21');
  });

  it('PR-11-020 · cpADigitos convierte CP0, CP1.1 y CP9.1 en 00, 11 y 91 [§8.3]', () => {
    expect(cpToDigits('CP0')).toBe('00');
    expect(cpToDigits('0')).toBe('00');
    expect(cpToDigits('CP1.1')).toBe('11');
    expect(cpToDigits('1.1')).toBe('11');
    expect(cpToDigits('CP9.1')).toBe('91');
    expect(cpToDigits('9.1')).toBe('91');
  });

  it('PR-11-021 · leerReporte separa las pruebas que no siguen la convención de nombre [Q1]', () => {
    const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vitest-json-'));
    const jsonFile = path.join(dirTmp, 'reporte.json');

    const jsonMock = {
      testResults: [
        {
          name: path.join(process.cwd(), 'tests/unit/ejemplo.test.ts'),
          assertionResults: [
            {
              title: 'PR-11-001 · Prueba correcta [A1]',
              status: 'passed',
              duration: 100,
            },
            {
              title: 'Prueba sin convención de nombre',
              status: 'passed',
              duration: 50,
            },
          ],
        },
      ],
    };

    fs.writeFileSync(jsonFile, JSON.stringify(jsonMock), 'utf8');

    const result = readReport(jsonFile);

    expect(result.pruebas.length).toBe(1);
    expect(result.pruebas[0]!.id).toBe('PR-11-001');
    expect(result.pruebas[0]!.tags).toEqual(['A1']);

    expect(result.sinConvencion.length).toBe(1);
    expect(result.sinConvencion[0]!.title).toBe('Prueba sin convención de nombre');

    fs.rmSync(dirTmp, { recursive: true, force: true });
  });
});
