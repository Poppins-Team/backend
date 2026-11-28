import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listarArchivosTs } from '../support/architecture/files.js';
import { scanSqlInterpolations } from '../support/architecture/sql-interpolation-scanner.js';

const ROOT = process.cwd();
const FIXTURE_DIR = path.join(ROOT, 'tmp', `s6-fixture-${process.pid}`);

afterAll(() => {
  fs.rmSync(FIXTURE_DIR, { recursive: true, force: true });
});

function fixture(name: string, code: string): string {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true });
  const file = path.join(FIXTURE_DIR, name);
  fs.writeFileSync(file, code, 'utf8');
  return file;
}

describe('escáner de SQL concatenado (S6)', () => {
  it('PR-81-001 · el escáner marca un parámetro, un campo de filtro o una variable interpolados en SQL y acepta los fragmentos fijos [S6, RS-09]', () => {
    const unsafe = fixture('unsafe.ts', `
      declare function query(sql: string, params?: unknown[]): void;
      const norm = (column: string) => \`lower(\${column})\`;
      export function byName(name: string, filter: { sort: string }) {
        query(\`select * from public.empresa where nombre = '\${name}'\`);
        query(\`select * from public.empresa order by \${filter.sort}\`);
        let column = 'nombre';
        query(\`select \${column} from public.empresa\`);
        query(\`select \${norm(name)} from public.empresa\`);
        query("select * from public.cupo where id = '" + name + "'");
      }
    `);
    const safe = fixture('safe.ts', `
      declare function query(sql: string, params?: unknown[]): void;
      const COLUMNS = 'id_empresa, nombre';
      const ORDER_BY = { precio: 'precio asc', nombre: 'nombre asc' } as const;
      const norm = (column: string) => \`lower(\${column})\`;
      export function list(sort: keyof typeof ORDER_BY, role: 'hogar' | 'personal', keys: (keyof typeof ORDER_BY)[], tx: boolean) {
        const where = \`where \${norm('e.sector')} = $1\`;
        query(\`select \${COLUMNS} from public.empresa \${where} order by \${ORDER_BY[sort]}\${tx ? ' for update' : ''}\`, [1]);
        query(\`select count(*) from public.reserva where \${role === 'hogar' ? 'id_usuario' : 'id_personal'} = $1\`, [1]);
        const sets = keys.map((k, i) => \`\${ORDER_BY[k]} = $\${i + 2}\`).join(', ');
        query(\`update public.empresa set \${sets} where id_empresa = $1\`, [1]);
      }
    `);
    const found = scanSqlInterpolations([unsafe, safe], ROOT);
    expect(found.filter((f) => f.file.endsWith('safe.ts') && !f.file.endsWith('unsafe.ts'))).toEqual([]);
    expect(found.filter((f) => f.file.endsWith('unsafe.ts')).map((f) => f.expression)).toEqual(['name', 'filter.sort', 'column', 'norm(name)', 'name']);
  });

  it('PR-81-002 · en src/ no hay SQL concatenado: todo lo interpolado en una consulta es texto fijo del código [S6, RS-09, A5]', () => {
    const files = listarArchivosTs(path.join(ROOT, 'src'));
    expect(files.length).toBeGreaterThan(50);
    const found = scanSqlInterpolations(files, ROOT);
    expect(found.map((f) => `${f.file}:${f.line} \${${f.expression}}`)).toEqual([]);
  });
});
