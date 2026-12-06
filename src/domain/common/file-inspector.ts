/**
 * Inspección de archivos subidos (D-10, RS-16): el tipo se decide por el contenido real, no por el nombre ni por
 * el Content-Type que manda el cliente, y las imágenes se reescriben sin metadatos (EXIF, GPS).
 */
export const DOCUMENT_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;

export type DocumentMime = keyof typeof DOCUMENT_TYPES;

/** Límite por archivo (D-8): 5 MB. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export interface InspectedFile {
  mime: DocumentMime;
  extension: (typeof DOCUMENT_TYPES)[DocumentMime];
  /** Contenido listo para guardar: imágenes sin metadatos; PDF tal cual. */
  content: Buffer;
}

export interface FileInspector {
  /** Lanza ErrorValidacion `tipo_archivo_no_permitido` si no es PDF, JPG ni PNG de verdad. */
  inspectDocument(content: Buffer): Promise<InspectedFile>;
  /** Foto de perfil (B5.2): solo JPG o PNG, sin metadatos y reducida para que ningún lado pase de `maxSide` píxeles. */
  inspectPhoto(content: Buffer, maxSide: number): Promise<InspectedFile>;
}
