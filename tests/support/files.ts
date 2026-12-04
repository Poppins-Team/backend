import sharp from 'sharp';

/**
 * Archivos de prueba generados en memoria (CP2.4): imágenes reales con metadatos, un PDF mínimo válido y un
 * "ejecutable" (cabecera MZ de Windows) para probar que el tipo se decide por el contenido.
 */
export async function jpegWithExif(): Promise<Buffer> {
  return sharp({ create: { width: 16, height: 16, channels: 3, background: '#c0ffee' } })
    .jpeg()
    .withExif({ IFD0: { Make: 'CamaraDePrueba', Model: 'Modelo-GPS', Copyright: 'dato-personal' } })
    .toBuffer();
}

export async function pngImage(): Promise<Buffer> {
  return sharp({ create: { width: 8, height: 8, channels: 4, background: '#00000000' } }).png().toBuffer();
}

export function minimalPdf(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');
}

/** Bytes de un ejecutable de Windows (cabecera MZ + PE) con cualquier nombre de archivo. */
export function fakeExecutable(): Buffer {
  const b = Buffer.alloc(256, 0);
  b.write('MZ', 0, 'latin1');
  b.writeUInt32LE(0x80, 0x3c);
  b.write('PE\0\0', 0x80, 'latin1');
  return b;
}

export async function exifOf(image: Buffer): Promise<Buffer | undefined> {
  return (await sharp(image).metadata()).exif;
}
