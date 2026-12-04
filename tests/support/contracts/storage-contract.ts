import { expect, it } from 'vitest';
import type { FileStorage } from '../../../src/domain/common/file-storage.js';
import { newRunId } from '../test-run.js';

export interface StorageContractEnvironment {
  storage: FileStorage;
  /** Descarga el contenido de una URL firmada; null si no sirve (vencida, sin firma o inexistente). */
  readUrl(url: string): Promise<Buffer | null>;
  note(path: string): void;
}

/** PNG de 1×1 píxel (el bucket `evidencias` solo admite imágenes). */
export const MINIMAL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let n = 0;
export function testPath(): string {
  n++;
  return `pruebas/${newRunId().toLowerCase()}/${n}-${Date.now()}.png`;
}

/** Contrato de `AlmacenArchivos` (doble en memoria y Supabase Storage real). */
export function storageContract(environment: () => StorageContractEnvironment, id: string): void {
  it(`${id} · subir, comprobar, leer por URL firmada y eliminar un archivo privado [RS-16, D-10]`, async () => {
    const { storage, readUrl, note } = environment();
    const path = testPath();
    await storage.upload('evidencias', path, MINIMAL_PNG, 'image/png');
    note(path);
    expect(await storage.exists('evidencias', path)).toBe(true);

    const url = await storage.signedUrl('evidencias', path);
    expect(url).not.toBe('');
    expect((await readUrl(url))?.equals(MINIMAL_PNG)).toBe(true);

    await storage.delete('evidencias', [path]);
    expect(await storage.exists('evidencias', path)).toBe(false);
    await storage.delete('evidencias', [path]);
  });
}
