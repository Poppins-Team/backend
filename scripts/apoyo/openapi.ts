import { stringify } from 'yaml';
import { generarDocumentoOpenApi } from '../../src/interfaces/http/openapi/documento.js';

const ENCABEZADO = '# Generado por `npm run openapi` desde los esquemas zod. No editar a mano.\n';

/** Texto YAML de `docs/openapi.yaml`. Lo usan el script y la prueba que verifica que el archivo está al día. */
export function textoOpenApi(): string {
  return ENCABEZADO + stringify(generarDocumentoOpenApi(), { lineWidth: 0, aliasDuplicateObjects: false });
}
