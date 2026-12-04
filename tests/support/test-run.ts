import { randomInt } from 'node:crypto';

/**
 * Marca de corrida de pruebas (§8.1): `prueba-<AAAAMMDD>-<6 caracteres Crockford>`. Todo dato que crea una
 * corrida lleva esta marca. CP1.5 añade el registro completo y la limpieza segura.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
let current: string | undefined;

export function newRunId(): string {
  if (!current) {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    current = process.env.TEST_RUN_ID ?? `prueba-${date}-${suffix}`;
  }
  return current;
}

/** Prefijo para nombres visibles creados por la corrida (empresas, categorías…). */
export function mark(): string {
  return `[PRUEBA ${newRunId()}]`;
}
