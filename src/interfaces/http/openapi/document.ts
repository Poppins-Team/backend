import { z } from 'zod';
import { esquemaError } from '../schemas/common/error.schema.js';
import { esquemaEstadoSalud } from '../schemas/health/health.schema.js';

/**
 * Documento OpenAPI 3.1 generado desde los esquemas zod (D-12). `scripts/generate-openapi.ts` lo escribe en
 * `docs/openapi.yaml`; una prueba falla si el archivo no está al día.
 *
 * Hasta CP2.1 (registro de rutas con metadatos) la lista de rutas documentadas se declara aquí.
 */
export type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface RutaDocumentada {
  metodo: Metodo;
  /** Camino relativo a `/api/v1`, con parámetros en formato OpenAPI (`/hogar/reservas/{id}`). */
  camino: string;
  resumen: string;
  etiqueta: string;
  publica: boolean;
  respuestas: Record<number, { descripcion: string; esquema?: z.ZodType }>;
}

export const RUTAS_DOCUMENTADAS: readonly RutaDocumentada[] = [
  {
    metodo: 'get',
    camino: '/salud',
    resumen: 'Vivacidad: el proceso responde',
    etiqueta: 'salud',
    publica: true,
    respuestas: { 200: { descripcion: 'La API está viva', esquema: esquemaEstadoSalud } },
  },
  {
    metodo: 'get',
    camino: '/salud/listo',
    resumen: 'Preparación: base de datos y Auth responden',
    etiqueta: 'salud',
    publica: true,
    respuestas: {
      200: { descripcion: 'Todas las dependencias responden', esquema: esquemaEstadoSalud },
      503: { descripcion: 'Alguna dependencia no responde', esquema: esquemaEstadoSalud },
    },
  },
];

/** Respuestas de error comunes a toda ruta. */
const ERRORES_COMUNES: Record<number, string> = {
  400: 'Petición inválida',
  404: 'No encontrado',
  413: 'Cuerpo demasiado grande',
  429: 'Demasiadas peticiones',
  500: 'Error interno',
};

function referencia(esquema: z.ZodType, componentes: Record<string, unknown>): Record<string, unknown> {
  const id = z.globalRegistry.get(esquema)?.id;
  const json = z.toJSONSchema(esquema, { target: 'draft-2020-12', unrepresentable: 'any' }) as Record<string, unknown>;
  delete json.$schema;
  if (!id) return json;
  // Con `id` en el esquema raíz, zod devuelve `{ $ref: '#/$defs/<id>', $defs: { <id>: … } }`: se toma la definición.
  const definiciones = json.$defs as Record<string, unknown> | undefined;
  componentes[id] = definiciones?.[id] ?? json;
  return { $ref: `#/components/schemas/${id}` };
}

export function generarDocumentoOpenApi(rutas: readonly RutaDocumentada[] = RUTAS_DOCUMENTADAS): Record<string, unknown> {
  const esquemas: Record<string, unknown> = {};
  const refError = referencia(esquemaError, esquemas);
  const paths: Record<string, Record<string, unknown>> = {};

  const ordenadas = [...rutas].sort((a, b) => a.camino.localeCompare(b.camino) || a.metodo.localeCompare(b.metodo));
  for (const ruta of ordenadas) {
    const respuestas: Record<string, unknown> = {};
    for (const [codigo, r] of Object.entries(ruta.respuestas)) {
      respuestas[codigo] = {
        description: r.descripcion,
        ...(r.esquema ? { content: { 'application/json': { schema: referencia(r.esquema, esquemas) } } } : {}),
      };
    }
    for (const [codigo, descripcion] of Object.entries(ERRORES_COMUNES)) {
      if (!(codigo in respuestas)) {
        respuestas[codigo] = { description: descripcion, content: { 'application/json': { schema: refError } } };
      }
    }
    paths[ruta.camino] ??= {};
    paths[ruta.camino]![ruta.metodo] = {
      summary: ruta.resumen,
      tags: [ruta.etiqueta],
      ...(ruta.publica ? { security: [] } : {}),
      parameters: [
        { name: 'X-Correlation-Id', in: 'header', required: false, schema: { type: 'string', pattern: '^[A-Za-z0-9._-]{8,64}$' } },
      ],
      responses: respuestas,
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'API Poppins',
      version: '1.0.0',
      description: 'API REST de Poppins (ORDEN-CC-BACKEND-1). Todas las rutas van bajo /api/v1.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ bearerAuth: [] }],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: Object.fromEntries(Object.entries(esquemas).sort(([a], [b]) => a.localeCompare(b))),
    },
  };
}
