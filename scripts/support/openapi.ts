import { stringify } from 'yaml';
import { generateOpenApiDocument } from '../../src/interfaces/http/openapi/document.js';

const HEADER = '# Generado por `npm run openapi` desde los esquemas zod. No editar a mano.\n';

/** Texto YAML de `docs/openapi.yaml`. Lo usan el script y la prueba que verifica que el archivo está al día. */
export function openApiText(): string {
  return HEADER + stringify(generateOpenApiDocument(), { lineWidth: 0, aliasDuplicateObjects: false });
}
