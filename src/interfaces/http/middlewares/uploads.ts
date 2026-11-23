import type { RequestHandler } from 'express';
import multer from 'multer';
import { MAX_UPLOAD_BYTES } from '../../../application/identity/contract.js';
import { CargaDemasiadoGrande, ErrorValidacion } from '../../../shared/errors.js';

/**
 * Subida multipart en memoria (D-10): nada se escribe en disco. Límites: 5 MB por archivo, solo los campos de
 * archivo declarados y como máximo uno por campo; los textos van en campos de hasta 100 KB.
 */
export function multipartFiles(fileFields: readonly string[], textFields: readonly string[]): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: fileFields.length, fields: textFields.length, fieldSize: 100 * 1024, parts: fileFields.length + textFields.length },
  }).fields(fileFields.map((name) => ({ name, maxCount: 1 })));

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
  const files = req.files as Record<string, { buffer: Buffer }[]> | undefined;
  return files?.[field]?.[0]?.buffer;
}
