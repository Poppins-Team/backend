import { z } from 'zod';
import { esquemaError } from '../schemas/common/error.schema.js';
import {
  esquemaCategorias, esquemaConsultaComparacion, esquemaConsultaCupos, esquemaConsultaFicha, esquemaCupos, esquemaFichaEmpresa,
  esquemaPaginaEmpresas, esquemaServiciosAdicionales,
} from '../schemas/catalog/catalog.schema.js';
import { esquemaEstadoSalud } from '../schemas/health/health.schema.js';
import { esquemaCerrarSesiones, esquemaCredencialesPropias } from '../schemas/identity/own-account.schema.js';
import {
  esquemaCambioPerfilConTelefono, esquemaConsentimiento, esquemaPerfilPropio, esquemaSolicitudSupresion, esquemaTicketCreado,
} from '../schemas/identity/me.schema.js';
import {
  DOCUMENT_FIELDS, esquemaCompletarHogar, esquemaEmpresaRegistrada, esquemaPerfilCreado, esquemaRegistroEmpresa, esquemaRegistroHogar,
} from '../schemas/identity/registration.schema.js';

/**
 * Documento OpenAPI 3.1 generado desde los esquemas zod (D-12). `scripts/generate-openapi.ts` lo escribe en
 * `docs/openapi.yaml`; una prueba falla si el archivo no está al día.
 *
 * La lista se declara aquí; una prueba (Q4) exige que coincida exactamente con las rutas de `v1Routes`.
 */
export type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface RutaDocumentada {
  metodo: Metodo;
  /** Camino relativo a `/api/v1`, con parámetros en formato OpenAPI (`/hogar/reservas/{id}`). */
  camino: string;
  resumen: string;
  etiqueta: string;
  publica: boolean;
  /** Esquema del cuerpo JSON de la petición, si lleva. Con `archivos`, es el campo `datos` de un multipart. */
  cuerpo?: z.ZodType;
  /** Parámetros de consulta (cada clave del objeto es un parámetro `in: query`). */
  consulta?: z.ZodObject;
  /** Campos de archivo de un cuerpo multipart/form-data (PDF, JPG o PNG de hasta 5 MB). */
  archivos?: readonly string[];
  respuestas: Record<number, { descripcion: string; esquema?: z.ZodType }>;
}

export const RUTAS_DOCUMENTADAS: readonly RutaDocumentada[] = [
  {
    metodo: 'get',
    camino: '/catalogo/categorias',
    resumen: 'Categorías de servicio (público)',
    etiqueta: 'catalogo',
    publica: true,
    respuestas: { 200: { descripcion: 'Categorías', esquema: esquemaCategorias } },
  },
  {
    metodo: 'get',
    camino: '/catalogo/servicios-adicionales',
    resumen: 'Servicios adicionales (público)',
    etiqueta: 'catalogo',
    publica: true,
    respuestas: { 200: { descripcion: 'Servicios adicionales', esquema: esquemaServiciosAdicionales } },
  },
  {
    metodo: 'get',
    camino: '/hogar/empresas',
    resumen: 'Comparar empresas certificadas que cubren la dirección y ofrecen la categoría (RF-02, D-36, D-37)',
    etiqueta: 'hogar',
    publica: false,
    consulta: esquemaConsultaComparacion,
    respuestas: {
      200: { descripcion: 'Página de empresas', esquema: esquemaPaginaEmpresas },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Solo hogares', esquema: esquemaError },
    },
  },
  {
    metodo: 'get',
    camino: '/hogar/empresas/{id}',
    resumen: 'Ficha de una empresa con servicios, adicionales, zonas y reseñas visibles (RF-03)',
    etiqueta: 'hogar',
    publica: false,
    consulta: esquemaConsultaFicha,
    respuestas: {
      200: { descripcion: 'Ficha', esquema: esquemaFichaEmpresa },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Solo hogares', esquema: esquemaError },
    },
  },
  {
    metodo: 'get',
    camino: '/hogar/empresas/{id}/cupos',
    resumen: 'Cupos futuros con capacidad libre de una empresa para una categoría',
    etiqueta: 'hogar',
    publica: false,
    consulta: esquemaConsultaCupos,
    respuestas: {
      200: { descripcion: 'Cupos', esquema: esquemaCupos },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Solo hogares', esquema: esquemaError },
    },
  },  {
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
  {
    metodo: 'patch',
    camino: '/yo/credenciales',
    resumen: 'Cambiar el correo o la contraseña propios (cierra las demás sesiones si cambia la contraseña)',
    etiqueta: 'cuenta',
    publica: false,
    cuerpo: esquemaCredencialesPropias,
    respuestas: {
      204: { descripcion: 'Credenciales actualizadas' },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Sin acceso con esta cuenta', esquema: esquemaError },
      409: { descripcion: 'El correo no se pudo cambiar', esquema: esquemaError },
    },
  },
  {
    metodo: 'post',
    camino: '/yo/cerrar-sesiones',
    resumen: 'Cerrar todas las sesiones o todas menos la actual',
    etiqueta: 'cuenta',
    publica: false,
    cuerpo: esquemaCerrarSesiones,
    respuestas: {
      204: { descripcion: 'Sesiones cerradas' },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Sin acceso con esta cuenta', esquema: esquemaError },
    },
  },
  {
    metodo: 'post',
    camino: '/registro/hogar',
    resumen: 'Registro de un hogar: credencial, perfil, teléfono opcional y consentimiento (RN-14)',
    etiqueta: 'registro',
    publica: true,
    cuerpo: esquemaRegistroHogar,
    respuestas: {
      201: { descripcion: 'Cuenta creada', esquema: esquemaPerfilCreado },
      409: { descripcion: 'No se pudo completar el registro con esos datos', esquema: esquemaError },
    },
  },
  {
    metodo: 'post',
    camino: '/registro/hogar/completar',
    resumen: 'Completar el perfil de hogar de una cuenta de Google sin rol (D-33)',
    etiqueta: 'registro',
    publica: false,
    cuerpo: esquemaCompletarHogar,
    respuestas: {
      201: { descripcion: 'Perfil creado', esquema: esquemaPerfilCreado },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'La cuenta no es de Google o ya tiene rol', esquema: esquemaError },
      409: { descripcion: 'El registro ya estaba completo', esquema: esquemaError },
    },
  },
  {
    metodo: 'post',
    camino: '/registro/empresa',
    resumen: 'Registro de una empresa: queda pendiente de certificación con su responsable invitado (D-30)',
    etiqueta: 'registro',
    publica: true,
    cuerpo: esquemaRegistroEmpresa,
    archivos: DOCUMENT_FIELDS,
    respuestas: {
      201: { descripcion: 'Empresa registrada', esquema: esquemaEmpresaRegistrada },
      409: { descripcion: 'RNC o correo ya registrados, o registro no completado', esquema: esquemaError },
    },
  },
  {
    metodo: 'get',
    camino: '/yo',
    resumen: 'Perfil propio y su estado según el rol',
    etiqueta: 'cuenta',
    publica: false,
    respuestas: {
      200: { descripcion: 'Perfil', esquema: esquemaPerfilPropio },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Sin acceso con esta cuenta', esquema: esquemaError },
    },
  },
  {
    metodo: 'patch',
    camino: '/yo',
    resumen: 'Cambiar los datos editables del perfil propio (lista blanca por rol; el administrador no tiene teléfono)',
    etiqueta: 'cuenta',
    publica: false,
    cuerpo: esquemaCambioPerfilConTelefono,
    respuestas: {
      200: { descripcion: 'Perfil actualizado', esquema: esquemaPerfilPropio },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Sin acceso con esta cuenta', esquema: esquemaError },
    },
  },
  {
    metodo: 'post',
    camino: '/yo/consentimiento',
    resumen: 'Aceptar una versión nueva de la política de privacidad',
    etiqueta: 'cuenta',
    publica: false,
    cuerpo: esquemaConsentimiento,
    respuestas: {
      204: { descripcion: 'Consentimiento registrado' },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Sin acceso con esta cuenta', esquema: esquemaError },
    },
  },
  {
    metodo: 'post',
    camino: '/yo/solicitud-supresion',
    resumen: 'Solicitar la supresión de los datos propios: abre un ticket para operaciones (D-39)',
    etiqueta: 'cuenta',
    publica: false,
    cuerpo: esquemaSolicitudSupresion,
    respuestas: {
      201: { descripcion: 'Solicitud registrada', esquema: esquemaTicketCreado },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Solo un hogar puede solicitarla', esquema: esquemaError },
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

/** Un parámetro `in: query` por clave del esquema de consulta. */
function parametrosDeConsulta(ruta: RutaDocumentada): Record<string, unknown>[] {
  if (!ruta.consulta) return [];
  return Object.entries(ruta.consulta.shape).map(([name, schema]) => {
    const json = z.toJSONSchema(schema as z.ZodType, { target: 'draft-2020-12', unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
    delete json.$schema;
    return { name, in: 'query', required: !(schema as z.ZodType).safeParse(undefined).success, schema: json };
  });
}

/** Cuerpo JSON, o multipart con el JSON en `datos` y un archivo binario por campo. */
function cuerpoDe(ruta: RutaDocumentada, esquemas: Record<string, unknown>): Record<string, unknown> {
  const schema = referencia(ruta.cuerpo!, esquemas);
  if (!ruta.archivos) return { required: true, content: { 'application/json': { schema } } };
  const archivos = Object.fromEntries(ruta.archivos.map((a) => [a, { type: 'string', format: 'binary' }]));
  return {
    required: true,
    content: {
      'multipart/form-data': {
        schema: {
          type: 'object',
          required: ['datos', ...ruta.archivos],
          properties: { datos: { type: 'string', description: 'JSON con el esquema indicado', contentMediaType: 'application/json', contentSchema: schema }, ...archivos },
        },
      },
    },
  };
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
      ...(ruta.cuerpo ? { requestBody: cuerpoDe(ruta, esquemas) } : {}),
      parameters: [
        { name: 'X-Correlation-Id', in: 'header', required: false, schema: { type: 'string', pattern: '^[A-Za-z0-9._-]{8,64}$' } },
        ...parametrosDeConsulta(ruta),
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
