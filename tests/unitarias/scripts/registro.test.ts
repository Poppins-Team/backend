import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  cpADigitos,
  armarSeccion,
  regenerarMatriz,
  regenerarCabecera,
} from '../../../scripts/apoyo/registro.js';
import { leerReporte } from '../../../scripts/apoyo/vitest-json.js';

describe('PR-11 — Pruebas de scripts de apoyo y registro', () => {
  it('PR-11-018 · registrar-pruebas arma la sección con filas ordenadas, tipo por carpeta y resultado [§8.3]', () => {
    const pruebas = [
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
        archivo: 'tests/unitarias/dominio.test.ts',
        estado: 'failed' as const,
        duracionMs: 50,
      },
    ];

    const seccion = armarSeccion(
      'CP1.1',
      'Titulo de prueba',
      'abc1234',
      '2026-11-21',
      'corrida-1',
      pruebas,
      'ninguno',
      '—',
      'ninguno'
    );

    expect(seccion).toContain('### CP1.1 — Titulo de prueba');
    const idx1 = seccion.indexOf('PR-11-001');
    const idx2 = seccion.indexOf('PR-11-002');
    expect(idx1).toBeLessThan(idx2);

    expect(seccion).toContain('| unitaria |');
    expect(seccion).toContain('| api |');
    expect(seccion).toContain('❌ falla');
    expect(seccion).toContain('✅ pasa');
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
| PR-11-001 | unitaria | desc | RS-01 | tests/unitarias/a.test.ts | ❌ falla | 10 ms |

**Defectos encontrados y corregidos:** ninguno
**Métricas del checkpoint:** —
**Datos de prueba que quedaron:** ninguno

- PR-11-001 ✅ resuelto con nota de re-prueba
`;

    const matrizRegenerada = regenerarMatriz(markdownOriginal);
    expect(matrizRegenerada).toContain('| RS-01 | PR-11-001 | ✅ |');
    expect(matrizRegenerada).toContain('### CP1.1 — Test');

    const conCabecera = regenerarCabecera(matrizRegenerada, 'CP1.1', 'def5678', '2026-11-21');
    expect(conCabecera).toMatch(/^Resumen: 1 pruebas · 1 pasan · 0 defectos encontrados y corregidos · cobertura .+ % líneas$/m);
    expect(conCabecera).toContain('Última actualización: CP1.1 · sobre def5678 · 2026-11-21');
  });

  it('PR-11-020 · cpADigitos convierte CP0, CP1.1 y CP9.1 en 00, 11 y 91 [§8.3]', () => {
    expect(cpADigitos('CP0')).toBe('00');
    expect(cpADigitos('0')).toBe('00');
    expect(cpADigitos('CP1.1')).toBe('11');
    expect(cpADigitos('1.1')).toBe('11');
    expect(cpADigitos('CP9.1')).toBe('91');
    expect(cpADigitos('9.1')).toBe('91');
  });

  it('PR-11-021 · leerReporte separa las pruebas que no siguen la convención de nombre [Q1]', () => {
    const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vitest-json-'));
    const archivoJson = path.join(dirTmp, 'reporte.json');

    const jsonMock = {
      testResults: [
        {
          name: path.join(process.cwd(), 'tests/unitarias/ejemplo.test.ts'),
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

    fs.writeFileSync(archivoJson, JSON.stringify(jsonMock), 'utf8');

    const resultado = leerReporte(archivoJson);

    expect(resultado.pruebas.length).toBe(1);
    expect(resultado.pruebas[0]!.id).toBe('PR-11-001');
    expect(resultado.pruebas[0]!.etiquetas).toEqual(['A1']);

    expect(resultado.sinConvencion.length).toBe(1);
    expect(resultado.sinConvencion[0]!.titulo).toBe('Prueba sin convención de nombre');

    fs.rmSync(dirTmp, { recursive: true, force: true });
  });
});
