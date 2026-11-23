import { z } from 'zod';
import { esquemaError } from '../schemas/common/error.schema.js';
import {
  esquemaCategorias, esquemaConsultaComparacion, esquemaConsultaCupos, esquemaConsultaFicha, esquemaCupos, esquemaFichaEmpresa,
  esquemaPaginaEmpresas, esquemaServiciosAdicionales,
} from '../schemas/catalog/catalog.schema.js';
import { esquemaConsultaReservas, esquemaNuevaReserva, esquemaPaginaReservas, esquemaReserva } from '../schemas/bookings/bookings.schema.js';
import { esquemaCancelar, esquemaSeguimiento, esquemaVistaCancelacion } from '../schemas/bookings/follow-up.schema.js';
import { esquemaConsultaResenas, esquemaNuevaResena, esquemaPaginaResenas, esquemaResena } from '../schemas/reviews/reviews.schema.js';
import { esquemaEstadoSalud } from '../schemas/health/health.schema.js';
import {
  esquemaCambioDireccion, esquemaCambioMetodoPago, esquemaCambioPreferencias, esquemaCambioTelefono, esquemaConsultaTokenizar,
  esquemaDireccion, esquemaMetodoPago, esquemaNuevaDireccion, esquemaNuevoMetodoPago, esquemaNuevoTelefono, esquemaPreferencias,
  esquemaTelefono, esquemaTokenSimulado, listOf,
} from '../schemas/household/household.schema.js';
import { esquemaCerrarSesiones, esquemaCredencialesPropias } from '../schemas/identity/own-account.schema.js';
import {
  esquemaCambioPerfilConTelefono, esquemaConsentimiento, esquemaPerfilPropio, esquemaSolicitudSupresion, esquemaTicketCreado,
} from '../schemas/identity/me.schema.js';
import {
  DOCUMENT_FIELDS, esquemaCompletarHogar, esquemaEmpresaRegistrada, esquemaPerfilCreado, esquemaRegistroEmpresa, esquemaRegistroHogar,
} from '../schemas/identity/registration.schema.js';
import {
  esquemaConsultaPaginaPago, esquemaEstadoPago, esquemaIniciarPago, esquemaNotificacionRecibida, esquemaSesionPago,
} from '../schemas/payments/payments.schema.js';
import {
  esquemaNuevoTicket, esquemaNuevoMensaje, esquemaConsultaTickets, esquemaMensajeTicket,
  esquemaTicket, esquemaPaginaTickets,
} from '../schemas/support/tickets.schema.js';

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
  /** Cabeceras propias de la ruta (además de X-Correlation-Id). */
  cabeceras?: readonly { nombre: string; requerida: boolean; descripcion: string }[];
  /** Cuerpo de ejemplo válido para `cuerpo`: sale en OpenAPI y lo usa la batería de seguridad. Una prueba exige que exista y valide. */
  ejemplo?: unknown;
  /** Parámetros de consulta (cada clave del objeto es un parámetro `in: query`). */
  consulta?: z.ZodObject;
  /** Campos de archivo de un cuerpo multipart/form-data (PDF, JPG o PNG de hasta 5 MB). */
  archivos?: readonly string[];
  respuestas: Record<number, { descripcion: string; esquema?: z.ZodType }>;
}

/** Ruta del hogar con sus errores habituales (401, 403 y, con `:id`, 404). */
function rutaHogar(metodo: Metodo, camino: string, resumen: string, ok: [number, string, z.ZodType?], extra: Partial<RutaDocumentada> = {}): RutaDocumentada {
  const [codigo, descripcion, esquema] = ok;
  return {
    metodo, camino, resumen, etiqueta: 'hogar', publica: false, ...extra,
    respuestas: {
      [codigo]: { descripcion, ...(esquema ? { esquema } : {}) },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Solo hogares', esquema: esquemaError },
    },
  };
}

/** Agrega respuestas de error (con el esquema de error) a una ruta ya armada. */
function conRespuestas(ruta: RutaDocumentada, extra: Record<number, string>): RutaDocumentada {
  const respuestas = { ...ruta.respuestas };
  for (const [codigo, descripcion] of Object.entries(extra)) respuestas[Number(codigo)] = { descripcion, esquema: esquemaError };
  return { ...ruta, respuestas };
}

const listaDirecciones = listOf(esquemaDireccion, 'ListaDirecciones');
const listaTelefonos = listOf(esquemaTelefono, 'ListaTelefonos');
const listaMetodos = listOf(esquemaMetodoPago, 'ListaMetodosPago');

/** Datos del hogar (CP3.2). */
const RUTAS_DATOS_HOGAR: readonly RutaDocumentada[] = [
  rutaHogar('get', '/hogar/direcciones', 'Direcciones del hogar', [200, 'Direcciones', listaDirecciones]),
  rutaHogar('post', '/hogar/direcciones', 'Agregar una dirección (la primera es la principal)', [201, 'Dirección creada', esquemaDireccion], { cuerpo: esquemaNuevaDireccion, ejemplo: { calle: 'Calle 1 #2', sector: 'Piantini', ciudad: 'Santo Domingo' } }),
  rutaHogar('get', '/hogar/direcciones/{id}', 'Una dirección propia', [200, 'Dirección', esquemaDireccion]),
  rutaHogar('patch', '/hogar/direcciones/{id}', 'Cambiar una dirección o marcarla principal', [200, 'Dirección', esquemaDireccion], { cuerpo: esquemaCambioDireccion, ejemplo: { alias: 'Casa' } }),
  rutaHogar('delete', '/hogar/direcciones/{id}', 'Borrar una dirección (si era la principal, pasa a serlo la más antigua)', [204, 'Borrada']),
  rutaHogar('get', '/hogar/telefonos', 'Teléfonos del hogar', [200, 'Teléfonos', listaTelefonos]),
  rutaHogar('post', '/hogar/telefonos', 'Agregar un teléfono (el primero es el principal)', [201, 'Teléfono creado', esquemaTelefono], { cuerpo: esquemaNuevoTelefono, ejemplo: { numero: '809-555-0101', tipo: 'movil' } }),
  rutaHogar('get', '/hogar/telefonos/{id}', 'Un teléfono propio', [200, 'Teléfono', esquemaTelefono]),
  rutaHogar('patch', '/hogar/telefonos/{id}', 'Cambiar un teléfono o marcarlo principal', [200, 'Teléfono', esquemaTelefono], { cuerpo: esquemaCambioTelefono, ejemplo: { numero: '809-555-0102' } }),
  rutaHogar('delete', '/hogar/telefonos/{id}', 'Borrar un teléfono', [204, 'Borrado']),
  rutaHogar('get', '/hogar/metodos-pago', 'Métodos de pago (sin el token de la pasarela)', [200, 'Métodos', listaMetodos]),
  rutaHogar('post', '/hogar/metodos-pago', 'Agregar un método con el token de la pasarela y los últimos 4 dígitos (RN-08)', [201, 'Método creado', esquemaMetodoPago], { cuerpo: esquemaNuevoMetodoPago, ejemplo: { tipo: 'tarjeta_credito', token: 'tok_sim_000000000000000000000000', ultimosDigitos: '4242', vencimiento: '12/29' } }),
  rutaHogar('get', '/hogar/metodos-pago/{id}', 'Un método de pago propio', [200, 'Método', esquemaMetodoPago]),
  rutaHogar('patch', '/hogar/metodos-pago/{id}', 'Marcar como predeterminado', [200, 'Método', esquemaMetodoPago], { cuerpo: esquemaCambioMetodoPago, ejemplo: { predeterminado: true } }),
  rutaHogar('delete', '/hogar/metodos-pago/{id}', 'Borrar un método (los pagos conservan el tipo congelado)', [204, 'Borrado']),
  rutaHogar('get', '/hogar/preferencias-notificacion', 'Preferencias por tipo de evento (sin fila, activo)', [200, 'Preferencias', esquemaPreferencias]),
  rutaHogar('put', '/hogar/preferencias-notificacion', 'Activar o desactivar tipos de evento', [200, 'Preferencias', esquemaPreferencias], { cuerpo: esquemaCambioPreferencias, ejemplo: { preferencias: [{ tipo: 'pago_procesado', activo: false }] } }),
  {
    metodo: 'get', camino: '/pasarela-simulada/tokenizar', etiqueta: 'pasarela', publica: true, consulta: esquemaConsultaTokenizar,
    resumen: 'Página de tokenización del simulador: solo con el simulador activo y fuera de producción (recibe solo los últimos 4 dígitos)',
    respuestas: { 200: { descripcion: 'Token', esquema: esquemaTokenSimulado }, 404: { descripcion: 'Simulador apagado', esquema: esquemaError } },
  },
];
/** Reservas del hogar (CP3.3). */
const RUTAS_RESERVAS: readonly RutaDocumentada[] = [
  {
    ...rutaHogar('post', '/hogar/reservas', 'Agendar: bloquea el cupo y congela precios y dirección (RF-04). Exige la cabecera Idempotency-Key', [201, 'Reserva agendada (o la misma de un reenvío)', esquemaReserva], {
      cuerpo: esquemaNuevaReserva,
      ejemplo: { idEmpresa: '00000000-0000-4000-8000-000000000001', idCategoria: '00000000-0000-4000-8000-000000000002', idCupo: '00000000-0000-4000-8000-000000000003', idDireccion: '00000000-0000-4000-8000-000000000004', adicionales: [] },
    }),
    cabeceras: [{ nombre: 'Idempotency-Key', requerida: true, descripcion: '8 a 100 caracteres: letras, números, - o _. Un reenvío con la misma clave devuelve el mismo resultado (RN-09)' }],
  },
  rutaHogar('get', '/hogar/reservas', 'Reservas del hogar, de la más próxima a la más antigua', [200, 'Página de reservas', esquemaPaginaReservas], { consulta: esquemaConsultaReservas }),
  rutaHogar('get', '/hogar/reservas/{id}', 'Detalle de una reserva propia con su desglose', [200, 'Reserva', esquemaReserva]),
];
/** Pagos (CP3.4). */
const iniciarPago = rutaHogar('post', '/hogar/reservas/{id}/pago', 'Iniciar el pago de una reserva (RF-05, D-25). Exige la cabecera Idempotency-Key', [201, 'Sesión de pago creada', esquemaSesionPago], {
  cuerpo: esquemaIniciarPago,
  ejemplo: { metodoPagoTipo: 'tarjeta_credito' },
  cabeceras: [{ nombre: 'Idempotency-Key', requerida: true, descripcion: '8 a 100 caracteres: letras, números, - o _. Un reenvío con la misma clave devuelve la misma sesión (RN-09)' }],
});
const RUTAS_PAGOS: readonly RutaDocumentada[] = [
  {
    ...iniciarPago,
    respuestas: {
      ...iniciarPago.respuestas,
      404: { descripcion: 'Reserva o método de pago no encontrado', esquema: esquemaError },
      409: { descripcion: 'La reserva no está pendiente de pago o venció la retención', esquema: esquemaError },
      429: { descripcion: 'Máximo de intentos de pago (3 por reserva, 5 por hora)', esquema: esquemaError },
    },
  },
  rutaHogar('get', '/hogar/reservas/{id}/pago', 'Estado del pago de una reserva', [200, 'Estado del pago', esquemaEstadoPago]),
  {
    metodo: 'post',
    camino: '/pagos/notificacion',
    resumen: 'Recibir notificación de pago de la pasarela (RF-05)',
    etiqueta: 'pago',
    publica: true,
    respuestas: {
      200: { descripcion: 'Notificación recibida', esquema: esquemaNotificacionRecibida },
      401: { descripcion: 'Firma inválida', esquema: esquemaError },
    },
  },
  {
    metodo: 'get',
    camino: '/pasarela-simulada/pagar/{ref}',
    resumen: 'Página del simulador: confirmar o rechazar un pago',
    etiqueta: 'pasarela',
    publica: true,
    consulta: esquemaConsultaPaginaPago,
    respuestas: {
      200: { descripcion: 'Notificación recibida', esquema: esquemaNotificacionRecibida },
      404: { descripcion: 'Simulador apagado o referencia inválida', esquema: esquemaError },
    },
  },
];
/** Tickets del hogar (CP3.5, RF-13). */
const RUTAS_TICKETS: readonly RutaDocumentada[] = [
  rutaHogar('post', '/hogar/tickets', 'Abrir un ticket de soporte', [201, 'Ticket creado', esquemaTicket], {
    cuerpo: esquemaNuevoTicket,
    ejemplo: { tipo: 'calidad', descripcion: 'La limpieza quedó incompleta' },
  }),
  rutaHogar('get', '/hogar/tickets', 'Tickets del hogar con paginación', [200, 'Página de tickets', esquemaPaginaTickets], { consulta: esquemaConsultaTickets }),
  conRespuestas(rutaHogar('get', '/hogar/tickets/{id}', 'Detalle de un ticket con su hilo', [200, 'Ticket', esquemaTicket]), {
    404: 'Ticket no encontrado o de otro hogar',
  }),
  conRespuestas(rutaHogar('post', '/hogar/tickets/{id}/mensajes', 'Agregar un mensaje al ticket', [201, 'Mensaje creado', esquemaMensajeTicket], {
    cuerpo: esquemaNuevoMensaje,
    ejemplo: { contenido: 'Gracias, quedo atento' },
  }), { 404: 'Ticket no encontrado o de otro hogar', 409: 'El ticket está resuelto' }),
];
/** Seguimiento y cancelación del hogar (CP3.5, RF-06, D-28). */
const RUTAS_SEGUIMIENTO: readonly RutaDocumentada[] = [
  conRespuestas(rutaHogar('get', '/hogar/reservas/{id}/seguimiento', 'Seguimiento: hitos, estado, personal asignado y contacto de la empresa (RF-06)', [200, 'Seguimiento', esquemaSeguimiento]), {
    404: 'Reserva no encontrada o de otro hogar',
  }),
  conRespuestas(rutaHogar('get', '/hogar/reservas/{id}/cancelacion', 'Vista previa de la cancelación: porcentaje, retenido y reembolso (§7.4)', [200, 'Vista previa', esquemaVistaCancelacion]), {
    404: 'Reserva no encontrada o de otro hogar',
  }),
  conRespuestas(rutaHogar('post', '/hogar/reservas/{id}/cancelar', 'Cancelar desde agendada, confirmada o en_camino; exige el monto retenido aceptado (D-28)', [200, 'Reserva cancelada', esquemaVistaCancelacion], {
    cuerpo: esquemaCancelar,
    ejemplo: { motivo: 'Cambio de planes', montoRetenidoAceptadoCentavos: 0 },
  }), {
    404: 'Reserva no encontrada o de otro hogar',
    409: 'Ya empezó o terminó (abra un ticket), ya está cancelada, o la penalidad cambió (trae la vista previa nueva)',
  }),
];
/** Reseñas del hogar (CP3.6, RF-07). */
const RUTAS_RESENAS: readonly RutaDocumentada[] = [
  conRespuestas(rutaHogar('post', '/hogar/reservas/{id}/resena', 'Reseñar una reserva propia completada (una por reserva, RN-02)', [201, 'Reseña publicada', esquemaResena], {
    cuerpo: esquemaNuevaResena,
    ejemplo: { calificacion: 5, comentario: 'Muy puntuales y amables', etiquetas: ['puntual', 'amable'] },
  }), { 404: 'Reserva no encontrada o de otro hogar', 409: 'La reserva no está completada o ya fue reseñada' }),
  rutaHogar('get', '/hogar/resenas', 'Reseñas escritas por el hogar', [200, 'Página de reseñas', esquemaPaginaResenas], { consulta: esquemaConsultaResenas }),
];
export const RUTAS_DOCUMENTADAS: readonly RutaDocumentada[] = [
  ...RUTAS_DATOS_HOGAR,
  ...RUTAS_RESERVAS,
  ...RUTAS_PAGOS,
  ...RUTAS_TICKETS,
  ...RUTAS_SEGUIMIENTO,
  ...RUTAS_RESENAS,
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
    ejemplo: { correo: 'nuevo@ejemplo.do' },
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
    ejemplo: { alcance: 'otras' },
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
    ejemplo: { nombres: 'Ana', apellidos: 'Pérez', correo: 'ana@ejemplo.do', contrasena: 'Ejemplo2026', versionPolitica: '1.0' },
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
    ejemplo: { nombres: 'Ana', apellidos: 'Pérez', versionPolitica: '1.0' },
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
    ejemplo: {
      empresa: { razonSocial: 'Limpia SRL', nombreComercial: 'Limpia', rnc: '101234567', correoEmpresarial: 'info@limpia.do', telefono: '809-555-0000', direccionFiscal: 'Calle 1' },
      zonas: [{ zona: 'Piantini', provincia: 'Distrito Nacional' }],
      responsable: { nombres: 'Rosa', apellidos: 'Díaz', correo: 'rosa@limpia.do', contrasena: 'Ejemplo2026' },
      versionPolitica: '1.0',
    },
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
    ejemplo: { telefono: '809-555-0101' },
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
    ejemplo: { versionPolitica: '1.1' },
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
    ejemplo: { motivo: 'Ya no uso la app' },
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
  409: 'Conflicto',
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
  const example = ruta.ejemplo === undefined ? {} : { example: ruta.ejemplo };
  if (!ruta.archivos) return { required: true, content: { 'application/json': { schema, ...example } } };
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
        ...(ruta.cabeceras ?? []).map((c) => ({ name: c.nombre, in: 'header', required: c.requerida, description: c.descripcion, schema: { type: 'string' } })),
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