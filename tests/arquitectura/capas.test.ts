import { describe, expect, it } from 'vitest';
import { correrDepcruise } from '../apoyo/arquitectura/correr-depcruise.js';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

describe('capas', () => {
  it('PR-11-001 · el código de src no viola capas, mandato ni contratos entre módulos [A1, A2, A6]', () => {
    const violaciones = correrDepcruise();
    expect(violaciones).toEqual([]);
  });

  it('PR-11-002 · una violación plantada en interfaces, aplicacion y dominio hace fallar A1, A2 y A6 [A1, A2, A6]', () => {
    const plantadoDir = path.join(ROOT, 'src', 'interfaces', 'http', 'controladores', 'zz-plantado');
    const casoDir = path.join(ROOT, 'src', 'aplicacion', 'zz-plantado');
    const dominioDir = path.join(ROOT, 'src', 'dominio', 'zz-plantado');

    try { fs.rmSync(plantadoDir, { recursive: true, force: true }); } catch { /* limpiar si existe */ }
    try { fs.rmSync(casoDir, { recursive: true, force: true }); } catch { /* limpiar si existe */ }
    try { fs.rmSync(dominioDir, { recursive: true, force: true }); } catch { /* limpiar si existe */ }

    fs.mkdirSync(plantadoDir, { recursive: true });
    fs.mkdirSync(casoDir, { recursive: true });
    fs.mkdirSync(dominioDir, { recursive: true });

    fs.writeFileSync(path.join(plantadoDir, 'controlador.ts'),
      "import '../../../../infraestructura/adaptadores/sonda-proceso.js';\nimport 'pg';");
    fs.writeFileSync(path.join(casoDir, 'caso.ts'),
      "import '../salud/consultar-salud.js';");
    fs.writeFileSync(path.join(dominioDir, 'entidad.ts'),
      "import 'express';");

    try {
      const violaciones = correrDepcruise();
      interface ViolacionItem { regla: string; desde: string; hacia: string; }
      const violationNames = violaciones.map((v: ViolacionItem) => v.regla);

      expect(violationNames).toContain('A1-interfaces-sin-infraestructura');
      expect(violationNames).toContain('A2-pg-supabase-solo-infraestructura');
      expect(violationNames).toContain('A6-aplicacion-contratos-entre-modulos');
      expect(violationNames).toContain('A1-dominio-puro');
    } finally {
      fs.rmSync(plantadoDir, { recursive: true, force: true });
      fs.rmSync(casoDir, { recursive: true, force: true });
      fs.rmSync(dominioDir, { recursive: true, force: true });
    }
  });

  it('PR-11-003 · al quitar la violación plantada el código vuelve a 0 violaciones [A1, A2, A6]', () => {
    const violaciones = correrDepcruise();
    expect(violaciones).toEqual([]);

    expect(fs.existsSync(path.join(ROOT, 'src', 'interfaces', 'http', 'controladores', 'zz-plantado'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'src', 'aplicacion', 'zz-plantado'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'src', 'dominio', 'zz-plantado'))).toBe(false);
  });
});
