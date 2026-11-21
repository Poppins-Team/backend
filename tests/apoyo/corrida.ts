import { randomInt } from 'node:crypto';

/**
 * Marca de corrida de pruebas (§8.1): `prueba-<AAAAMMDD>-<6 caracteres Crockford>`. Todo dato que crea una
 * corrida lleva esta marca. CP1.5 añade el registro completo y la limpieza segura.
 */
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
let actual: string | undefined;

export function idCorrida(): string {
  if (!actual) {
    const fecha = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const sufijo = Array.from({ length: 6 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
    actual = process.env.ID_CORRIDA ?? `prueba-${fecha}-${sufijo}`;
  }
  return actual;
}

/** Prefijo para nombres visibles creados por la corrida (empresas, categorías…). */
export function marca(): string {
  return `[PRUEBA ${idCorrida()}]`;
}
