import type { RequestHandler } from 'express';
import multer from 'multer';
import { MAX_UPLOAD_BYTES } from '../../../application/identity/contract.js';
import { CargaDemasiadoGrande, ErrorValidacion } from '../../../shared/errors.js';

/** Un campo de archivo: por nombre (un archivo) o con su máximo (varios archivos en el mismo campo). */
export type FileField = string | { name: string; maxCount: number };

const fieldName = (f: FileField) => (typeof f === 'string' ? f : f.name);
const fieldMax = (f: FileField) => (typeof f === 'string' ? 1 : f.maxCount);

/**
 * Subida multipart en memoria (D-10): nada se escribe en disco. Límites: 5 MB por archivo, solo los campos de
 * archivo declarados y como máximo los archivos declarados por campo; los textos van en campos de hasta 100 KB.
 */
export function multipartFiles(fileFields: readonly FileField[], textFields: readonly string[]): RequestHandler {
  const totalFiles = fileFields.reduce((n, f) => n + fieldMax(f), 0);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: totalFiles, fields: textFields.length, fieldSize: 100 * 1024, parts: totalFiles + textFields.length },
  }).fields(fileFields.map((f) => ({ name: fieldName(f), maxCount: fieldMax(f) })));

  return (req, res, next) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      const code = (err as { code?: string }).code;
      if (code === 'LIMIT_FILE_SIZE') {
        next(new CargaDemasiadoGrande('Cada archivo puede pesar hasta 5 MB', 'archivo_demasiado_grande'));
        return;
      }
      // Campo de archivo no declarado, archivos de más o cuerpo mal formado.
      next(new ErrorValidacion('La subida no es válida', { motivo: code ?? 'multipart_invalido' }, 'subida_invalida'));
    });
  };
}

/** Archivo de un campo, o undefined. */
export function uploadedFile(req: { files?: unknown }, field: string): Buffer | undefined {
  return uploadedFiles(req, field)[0];
}

/** Todos los archivos de un campo (vacío si no vino ninguno). */
export function uploadedFiles(req: { files?: unknown }, field: string): Buffer[] {
  const files = req.files as Record<string, { buffer: Buffer }[]> | undefined;
  return (files?.[field] ?? []).map((f) => f.buffer);
}
