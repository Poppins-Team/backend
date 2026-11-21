export type Operacion = 'insert' | 'update' | 'delete';

export interface Escritura { operacion: Operacion; tabla: string; }

/** Nombres de `create table [if not exists] [public.]<nombre>` (sin esquema, en minúsculas). */
export function extraerTablasDelEsquema(sql: string): string[] {
  // Regex corregido: captura solo el nombre de la tabla después de 'create table', ignorando 'if not exists' y 'public.'
  const regex = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?(\w+)"?/gi;
  const matches = sql.matchAll(regex);
  const tablas = new Set<string>();
  for (const m of matches) {
    if (m[1]) {
      tablas.add(m[1].toLowerCase());
    }
  }
  return [...tablas].sort();
}

function limpiarNombreTabla(raw: string): string {
  let limpia = raw.replace(/"/g, '').toLowerCase();
  // Quitar prefijo 'public.' si existe, pero conservar 'interno.'
  if (limpia.startsWith('public.')) {
    limpia = limpia.slice(7);
  }
  return limpia;
}

/** Escrituras SQL en un texto. `public.x` → `x`; `interno.x` se conserva como `interno.x`. Minúsculas. Sin repetir. */
export function extraerEscrituras(codigo: string): Escritura[] {
  const escrituras: Escritura[] = [];
  // El grupo 1 captura el nombre completo, con esquema opcional: `public.x`, `interno.x`, `"x"`.
  const regexes: { operacion: Operacion; regex: RegExp }[] = [
    { operacion: 'insert', regex: /\binsert\s+into\s+((?:"?\w+"?\.)?"?\w+"?)/gi },
    { operacion: 'update', regex: /\bupdate\s+((?:"?\w+"?\.)?"?\w+"?)\s+set\b/gi },
    { operacion: 'delete', regex: /\bdelete\s+from\s+((?:"?\w+"?\.)?"?\w+"?)/gi },
  ];

  for (const { operacion, regex } of regexes) {
    for (const m of codigo.matchAll(regex)) {
      if (m[1]) {
        escrituras.push({ operacion, tabla: limpiarNombreTabla(m[1]) });
      }
    }
  }

  const unicas: Escritura[] = [];
  for (const e of escrituras) {
    if (!unicas.some(u => u.operacion === e.operacion && u.tabla === e.tabla)) {
      unicas.push(e);
    }
  }
  return unicas;
}

export function incumplimientosMandato(mandato: 'LE' | 'I' | 'L', escrituras: Escritura[]): Escritura[] {
  if (mandato === 'LE') return [];
  if (mandato === 'I') {
    return escrituras.filter(e => e.operacion === 'update' || e.operacion === 'delete');
  }
  if (mandato === 'L') {
    return escrituras;
  }
  return [];
}

/** Valor de `export const MANDATO … = 'LE' | 'I' | 'L'` en un archivo de repositorio, o null si no lo declara. */
export function extraerMandato(codigo: string): 'LE' | 'I' | 'L' | null {
  const m = codigo.match(/export\s+const\s+MANDATO\s*(?::\s*Mandato\s*)?=\s*['"](LE|I|L)['"]/);
  return m ? (m[1] as 'LE' | 'I' | 'L') : null;
}

/** true si el texto contiene SQL de datos (select…from, insert into, update … set, delete from). */
export function contieneSql(codigo: string): boolean {
  const sqlPattern = /\b(?:select\s+[\s\S]{1,300}?\bfrom\s+"?\w|insert\s+into\s+((?:"?\w+"?\.)?"?\w+"?)|update\s+((?:"?\w+"?\.)?"?\w+"?)\s+set\b|delete\s+from\s+((?:"?\w+"?\.)?"?\w+"?))/i;
  return sqlPattern.test(codigo);
}
