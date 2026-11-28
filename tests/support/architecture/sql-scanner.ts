export type Operation = 'insert' | 'update' | 'delete';

export interface Write { operation: Operation; table: string; }

/** Nombres de `create table [if not exists] [public.]<nombre>` (sin esquema, en minúsculas). */
export function extractSchemaTables(sql: string): string[] {
  // Regex corregido: captura solo el nombre de la tabla después de 'create table', ignorando 'if not exists' y 'public.'
  const regex = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?(\w+)"?/gi;
  const matches = sql.matchAll(regex);
  const tables = new Set<string>();
  for (const m of matches) {
    if (m[1]) {
      tables.add(m[1].toLowerCase());
    }
  }
  return [...tables].sort();
}

function cleanTableName(raw: string): string {
  let clean = raw.replace(/"/g, '').toLowerCase();
  // Quitar prefijo 'public.' si existe, pero conservar 'interno.'
  if (clean.startsWith('public.')) {
    clean = clean.slice(7);
  }
  return clean;
}

/** Escrituras SQL en un texto. `public.x` → `x`; `interno.x` se conserva como `interno.x`. Minúsculas. Sin repetir. */
export function extractWrites(code: string): Write[] {
  const writes: Write[] = [];
  // El grupo 1 captura el nombre completo, con esquema opcional: `public.x`, `interno.x`, `"x"`.
  const regexes: { operation: Operation; regex: RegExp }[] = [
    { operation: 'insert', regex: /\binsert\s+into\s+((?:"?\w+"?\.)?"?\w+"?)/gi },
    { operation: 'update', regex: /\bupdate\s+((?:"?\w+"?\.)?"?\w+"?)\s+set\b/gi },
    { operation: 'delete', regex: /\bdelete\s+from\s+((?:"?\w+"?\.)?"?\w+"?)/gi },
  ];

  for (const { operation, regex } of regexes) {
    for (const m of code.matchAll(regex)) {
      if (m[1]) {
        writes.push({ operation, table: cleanTableName(m[1]) });
      }
    }
  }

  const unique: Write[] = [];
  for (const e of writes) {
    if (!unique.some(u => u.operation === e.operation && u.table === e.table)) {
      unique.push(e);
    }
  }
  return unique;
}

export function mandateViolations(mandate: 'LE' | 'I' | 'L', writes: Write[]): Write[] {
  if (mandate === 'LE') return [];
  if (mandate === 'I') {
    return writes.filter(e => e.operation === 'update' || e.operation === 'delete');
  }
  if (mandate === 'L') {
    return writes;
  }
  return [];
}

/** Valor de `export const MANDATE … = 'LE' | 'I' | 'L'` en un archivo de repositorio, o null si no lo declara. */
export function extractMandate(code: string): 'LE' | 'I' | 'L' | null {
  const m = code.match(/export\s+const\s+MANDATE\s*(?::\s*Mandate\s*)?=\s*['"](LE|I|L)['"]/);
  return m ? (m[1] as 'LE' | 'I' | 'L') : null;
}

/** true si el texto contiene SQL de datos (select…from, insert into, update … set, delete from). */
export function containsSql(code: string): boolean {
  const sqlPattern = /\b(?:select\s+[\s\S]{1,300}?\bfrom\s+"?\w|insert\s+into\s+((?:"?\w+"?\.)?"?\w+"?)|update\s+((?:"?\w+"?\.)?"?\w+"?)\s+set\b|delete\s+from\s+((?:"?\w+"?\.)?"?\w+"?))/i;
  return sqlPattern.test(code);
}
