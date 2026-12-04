import { describe, expect, it } from 'vitest';
import { runDepcruise } from '../support/architecture/run-depcruise.js';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

describe('capas', () => {
  it('PR-11-001 · el código de src no viola capas, mandato ni contratos entre módulos [A1, A2, A6]', () => {
    const violations = runDepcruise();
    expect(violations).toEqual([]);
  });

  it('PR-11-002 · una violación plantada en interfaces, aplicacion y dominio hace fallar A1, A2 y A6 [A1, A2, A6]', () => {
    const plantedDir = path.join(ROOT, 'src', 'interfaces', 'http', 'controllers', 'zz-planted');
    const caseDir = path.join(ROOT, 'src', 'application', 'zz-planted');
    const domainDir = path.join(ROOT, 'src', 'domain', 'zz-planted');

    try { fs.rmSync(plantedDir, { recursive: true, force: true }); } catch { /* limpiar si existe */ }
    try { fs.rmSync(caseDir, { recursive: true, force: true }); } catch { /* limpiar si existe */ }
    try { fs.rmSync(domainDir, { recursive: true, force: true }); } catch { /* limpiar si existe */ }

    fs.mkdirSync(plantedDir, { recursive: true });
    fs.mkdirSync(caseDir, { recursive: true });
    fs.mkdirSync(domainDir, { recursive: true });

    fs.writeFileSync(path.join(plantedDir, 'controller.ts'),
      "import '../../../../infrastructure/adapters/process-probe.js';\nimport 'pg';");
    fs.writeFileSync(path.join(caseDir, 'use-case.ts'),
      "import '../health/check-health.js';");
    fs.writeFileSync(path.join(domainDir, 'entity.ts'),
      "import 'express';");

    try {
      const violations = runDepcruise();
      const violationNames = violations.map((v) => v.rule);

      expect(violationNames).toContain('A1-interfaces-no-infrastructure');
      expect(violationNames).toContain('A2-pg-supabase-infrastructure-only');
      expect(violationNames).toContain('A6-application-contracts-between-modules');
      expect(violationNames).toContain('A1-pure-domain');
    } finally {
      fs.rmSync(plantedDir, { recursive: true, force: true });
      fs.rmSync(caseDir, { recursive: true, force: true });
      fs.rmSync(domainDir, { recursive: true, force: true });
    }
  });

  it('PR-11-003 · al quitar la violación plantada el código vuelve a 0 violaciones [A1, A2, A6]', () => {
    const violations = runDepcruise();
    expect(violations).toEqual([]);

    expect(fs.existsSync(path.join(ROOT, 'src', 'interfaces', 'http', 'controllers', 'zz-planted'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'src', 'application', 'zz-planted'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'src', 'domain', 'zz-planted'))).toBe(false);
  });
});
