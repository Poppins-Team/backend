import { expect, it } from 'vitest';
import type { AlmacenArchivos } from '../../../src/dominio/comun/almacen-archivos.js';
import { idCorrida } from '../corrida.js';

export interface EntornoContratoAlmacen {
  almacen: AlmacenArchivos;
  /** Descarga el contenido de una URL firmada; null si no sirve (vencida, sin firma o inexistente). */
  leerUrl(url: string): Promise<Buffer | null>;
  anotar(ruta: string): void;
}

/** PNG de 1×1 píxel (el bucket `evidencias` solo admite imágenes). */
export const PNG_MINIMO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let n = 0;
export function rutaPrueba(): string {
  n++;
  return `pruebas/${idCorrida().toLowerCase()}/${n}-${Date.now()}.png`;
}

/** Contrato de `AlmacenArchivos` (doble en memoria y Supabase Storage real). */
export function contratoAlmacen(entorno: () => EntornoContratoAlmacen, id: string): void {
  it(`${id} · subir, comprobar, leer por URL firmada y eliminar un archivo privado [RS-16, D-10]`, async () => {
    const { almacen, leerUrl, anotar } = entorno();
    const ruta = rutaPrueba();
    await almacen.subir('evidencias', ruta, PNG_MINIMO, 'image/png');
    anotar(ruta);
    expect(await almacen.existe('evidencias', ruta)).toBe(true);

    const url = await almacen.urlFirmada('evidencias', ruta);
    expect(url).not.toBe('');
    expect((await leerUrl(url))?.equals(PNG_MINIMO)).toBe(true);

    await almacen.eliminar('evidencias', [ruta]);
    expect(await almacen.existe('evidencias', ruta)).toBe(false);
    await almacen.eliminar('evidencias', [ruta]);
  });
}
