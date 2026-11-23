import { describe, expect, it } from 'vitest';
import { FileInspectorSharp } from '../../../src/infrastructure/adapters/file-inspector.js';
import { exifOf, fakeExecutable, jpegWithExif, minimalPdf, pngImage } from '../../support/files.js';

/** Inspección real con file-type y sharp (D-10, RS-16). */
const inspector = new FileInspectorSharp();

describe('inspección de archivos', () => {
  it('PR-24-001 · una foto JPG sale sin EXIF; PNG y PDF se aceptan con su tipo real [S11, RS-16]', async () => {
    const photo = await jpegWithExif();
    expect(await exifOf(photo)).toBeDefined();
    const cleaned = await inspector.inspectDocument(photo);
    expect(cleaned).toMatchObject({ mime: 'image/jpeg', extension: 'jpg' });
    expect(await exifOf(cleaned.content)).toBeUndefined();
    expect(cleaned.content.includes(Buffer.from('CamaraDePrueba'))).toBe(false);

    expect(await inspector.inspectDocument(await pngImage())).toMatchObject({ mime: 'image/png', extension: 'png' });
    const pdf = minimalPdf();
    expect(await inspector.inspectDocument(pdf)).toEqual({ mime: 'application/pdf', extension: 'pdf', content: pdf });
  });

  it('PR-24-002 · un ejecutable renombrado, bytes cualquiera o una imagen corrupta se rechazan con 400 [S11, RS-16]', async () => {
    const corruptJpeg = Buffer.concat([(await jpegWithExif()).subarray(0, 40), Buffer.alloc(64, 0)]);
    for (const content of [fakeExecutable(), Buffer.from('hola, no soy un pdf'), Buffer.alloc(0), corruptJpeg]) {
      await expect(inspector.inspectDocument(content)).rejects.toMatchObject({ estadoHttp: 400, codigo: 'tipo_archivo_no_permitido' });
    }
  });
});
