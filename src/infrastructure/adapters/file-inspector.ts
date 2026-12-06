import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { DOCUMENT_TYPES, type DocumentMime, type FileInspector, type InspectedFile } from '../../domain/common/file-inspector.js';
import { ValidationError } from '../../shared/errors.js';

const notAllowed = () => new ValidationError('Solo se aceptan archivos PDF, JPG o PNG', undefined, 'file_type_not_allowed');

/**
 * `file-type` decide el tipo por los bytes (un ejecutable renombrado a .pdf no pasa) y `sharp` reescribe las
 * imágenes: aplica la orientación y descarta todos los metadatos (EXIF, GPS, XMP), porque sharp no los copia a la
 * salida salvo que se le pida (RS-16, D-10).
 */
export class FileInspectorSharp implements FileInspector {
  async inspectPhoto(content: Buffer, maxSide: number): Promise<InspectedFile> {
    const detected = await fileTypeFromBuffer(content);
    if (!detected || (detected.mime !== 'image/jpeg' && detected.mime !== 'image/png')) {
      throw new ValidationError('La foto debe ser una imagen JPG o PNG', undefined, 'photo_not_image');
    }
    const mime = detected.mime;
    try {
      const image = sharp(content, { failOn: 'error' }).rotate().resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });
      const clean = mime === 'image/jpeg' ? await image.jpeg({ quality: 85 }).toBuffer() : await image.png().toBuffer();
      return { mime, extension: DOCUMENT_TYPES[mime], content: clean };
    } catch {
      throw new ValidationError('La foto debe ser una imagen JPG o PNG', undefined, 'photo_not_image');
    }
  }

  async inspectDocument(content: Buffer): Promise<InspectedFile> {
    const detected = await fileTypeFromBuffer(content);
    if (!detected || !(detected.mime in DOCUMENT_TYPES)) throw notAllowed();
    const mime = detected.mime as DocumentMime;
    const extension = DOCUMENT_TYPES[mime];
    if (mime === 'application/pdf') return { mime, extension, content };
    try {
      const image = sharp(content, { failOn: 'error' }).rotate();
      const clean = mime === 'image/jpeg' ? await image.jpeg({ quality: 90 }).toBuffer() : await image.png().toBuffer();
      return { mime, extension, content: clean };
    } catch {
      // Una imagen corrupta o que no se puede decodificar se rechaza igual que un tipo no permitido.
      throw notAllowed();
    }
  }
}
