/**
 * CSV seguro para hojas de cálculo (CP4.5, CP6.5). Cada texto va entre comillas (con las comillas internas
 * duplicadas, así comas, saltos de línea y acentos viajan bien) y nunca se interpreta como fórmula: si empieza con
 * `=`, `+`, `-`, `@`, tabulador o retorno de carro se le antepone `'` (inyección de fórmulas, OWASP).
 */
export type CsvValue = string | number | null;

export function csvCell(value: CsvValue): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Filas a CSV con fin de línea CRLF (RFC 4180). */
export function toCsv(rows: readonly (readonly CsvValue[])[]): string {
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
