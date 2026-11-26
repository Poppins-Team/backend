import { z } from 'zod';
import { esquemaError } from '../schemas/common/error.schema.js';
import {
  esquemaCategorias, esquemaConsultaComparacion, esquemaConsultaCupos, esquemaConsultaFicha, esquemaCupos, esquemaFichaEmpresa,
  esquemaPaginaEmpresas, esquemaServiciosAdicionales,
} from '../schemas/catalog/catalog.schema.js';
import { esquemaConsultaReservas, esquemaNuevaReserva, esquemaPaginaReservas, esquemaReserva } from '../schemas/bookings/bookings.schema.js';
import { esquemaCancelar, esquemaSeguimiento, esquemaVistaCancelacion } from '../schemas/bookings/follow-up.schema.js';
import { esquemaConsultaResenas, esquemaNuevaResena, esquemaPaginaResenas, esquemaResena } from '../schemas/reviews/reviews.schema.js';
import {
  esquemaAdicionalEmpresa, esquemaCambioPerfilEmpresa, esquemaCambioZona, esquemaNuevaZona, esquemaPerfilEmpresa, esquemaPrecioAdicional,
  esquemaPrecioServicio, esquemaServicioEmpresa, esquemaVerificacionEmpresa, esquemaZona, LOGO_FIELD,
} from '../schemas/company/company.schema.js';
import {
  esquemaCambioPersonal, esquemaCredencialesPersonal, esquemaDetallePersonal, esquemaInvitarResponsable, esquemaNuevoPersonal,
  esquemaPersonal, esquemaResponsable, esquemaResultadoEliminacion, STAFF_DOCUMENT_FIELDS,
} from '../schemas/company/team.schema.js';
import {
  esquemaAgenda, esquemaCambioCupo, esquemaConsultaAgenda, esquemaConsultaCuposEmpresa, esquemaCupoEmpresa, esquemaNuevoCupo, esquemaPaginaCupos,
} from '../schemas/company/schedule.schema.js';
import {
  esquemaAsignar, esquemaCancelarEmpresa, esquemaConsultaReservasEmpresa, esquemaPaginaReservasEmpresa, esquemaReasignar, esquemaReservaEmpresa,
} from '../schemas/company/company-bookings.schema.js';
import {
  esquemaConsultaMetricas, esquemaConsultaPagosEmpresa, esquemaConsultaResenasEmpresa, esquemaMetricas, esquemaPaginaPagosEmpresa,
  esquemaPaginaResenasEmpresa,
} from '../schemas/company/insights.schema.js';
import { esquemaEstadoSalud } from '../schemas/health/health.schema.js';
import {
  esquemaConsultaEmpresasAdmin, esquemaConsultaVerificaciones, esquemaEmpresaAdmin, esquemaMotivoSuspension, esquemaObservaciones,
  esquemaPaginaEmpresasAdmin, esquemaPaginaVerificaciones, esquemaUrlDocumento, esquemaVerificacionPersonalAdmin,
} from '../schemas/admin/certification.schema.js';
import {
  esquemaConsultaCuentas, esquemaCredencialesCuenta, esquemaCuenta, esquemaNivelAdministrador, esquemaNuevoAdministrador, esquemaPaginaCuentas,
  esquemaResultadoEliminacionCuenta,
} from '../schemas/admin/accounts.schema.js';
import {
  esquemaComision, esquemaComisionEmpresa, esquemaConciliacion, esquemaConsultaConciliacion, esquemaConsultaPagina, esquemaConsultaPagosAdmin,
  esquemaLiquidacion, esquemaPagoAdmin, esquemaPaginaPagosAdmin, esquemaPaginaReembolsosPendientes, esquemaReembolso, esquemaResultadoLiquidacion,
} from '../schemas/admin/payments.schema.js';
import {
  esquemaAsignarTicket, esquemaCancelarReservaAdmin, esquemaConsultaIncidenciasAdmin, esquemaConsultaResenasAdmin, esquemaConsultaTicketsAdmin,
  esquemaEstadoIncidencia, esquemaIncidenciaAdmin, esquemaModerarResena, esquemaPaginaIncidenciasAdmin, esquemaPaginaResenasAdmin,
  esquemaPaginaTicketsAdmin, esquemaResenaAdmin, esquemaReservaCanceladaAdmin, esquemaResolverTicket, esquemaTicketAdmin,
} from '../schemas/admin/support.schema.js';
import {
  esquemaAdicional, esquemaAdicionalAdmin, esquemaCambioCategoria, esquemaCategoriaAdmin, esquemaConsultaBitacora, esquemaConsultaReporte,
  esquemaListaAdicionalesAdmin, esquemaListaCategoriasAdmin, esquemaNuevaCategoria, esquemaPaginaBitacora, esquemaReporte,
} from '../schemas/admin/reports.schema.js';
import { esquemaConsultaNotificaciones, esquemaLeerTodas, esquemaPaginaNotificaciones } from '../schemas/notifications/notifications.schema.js';
import {
  EVIDENCE_FIELD, EVIDENCE_MAX, esquemaAsignacion, esquemaCompletar, esquemaConsultaAsignaciones, esquemaConsultaIncidencias, esquemaIncidencia,
  esquemaIniciarTrayecto, esquemaNuevaIncidencia, esquemaPaginaAsignaciones, esquemaPaginaIncidencias,
} from '../schemas/staff/field-operations.schema.js';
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
  /** Campos de archivo que admiten varios archivos (van como arreglo binario), con su mínimo y su máximo. */
  archivosVarios?: Readonly<Record<string, { minimo: number; maximo: number }>>;
  /** Campos de texto de un multipart sin `datos`: cada clave del esquema es un campo de texto. */
  textos?: z.ZodObject;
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

/** Ruta del responsable de empresa con sus errores habituales (401 y 403: otro rol o D-30). */
function rutaEmpresa(metodo: Metodo, camino: string, resumen: string, ok: [number, string, z.ZodType?], extra: Partial<RutaDocumentada> = {}): RutaDocumentada {
  const [codigo, descripcion, esquema] = ok;
  return {
    metodo, camino, resumen, etiqueta: 'empresa', publica: false, ...extra,
    respuestas: {
      [codigo]: { descripcion, ...(esquema ? { esquema } : {}) },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Solo responsables; empresa no certificada o suspendida (D-30)', esquema: esquemaError },
      ...extra.respuestas,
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
const lista = (esquema: z.ZodType, id: string) => z.array(esquema).meta({ id });
const nf = (que: string) => ({ 404: { descripcion: `${que} no encontrado o de otra empresa`, esquema: esquemaError } });
/** Empresa: perfil, cobertura, servicios y verificación (CP4.1, RF-08, D-30). */
const RUTAS_EMPRESA_PERFIL: readonly RutaDocumentada[] = [
  rutaEmpresa('get', '/empresa/perfil', 'Perfil de la empresa (también con la empresa pendiente, D-30)', [200, 'Perfil', esquemaPerfilEmpresa]),
  rutaEmpresa('patch', '/empresa/perfil', 'Editar el perfil (la razón social y el RNC los cambia un administrador)', [200, 'Perfil', esquemaPerfilEmpresa], {
    cuerpo: esquemaCambioPerfilEmpresa, ejemplo: { nombreComercial: 'Limpieza Total', telefonoContacto: '809-555-0101' },
  }),
  rutaEmpresa('put', '/empresa/perfil/logo', 'Subir el logo (JPG o PNG, sin metadatos)', [200, 'Perfil con el logo nuevo', esquemaPerfilEmpresa], { archivos: [LOGO_FIELD] }),
  rutaEmpresa('get', '/empresa/zonas', 'Zonas de cobertura', [200, 'Zonas', lista(esquemaZona, 'ListaZonas')]),
  rutaEmpresa('post', '/empresa/zonas', 'Agregar una zona de cobertura', [201, 'Zona creada', esquemaZona], {
    cuerpo: esquemaNuevaZona, ejemplo: { zona: 'Naco', provincia: 'Distrito Nacional' },
  }),
  rutaEmpresa('patch', '/empresa/zonas/{id}', 'Editar una zona', [200, 'Zona', esquemaZona], {
    cuerpo: esquemaCambioZona, ejemplo: { zona: 'Piantini' }, respuestas: nf('Zona'),
  }),
  rutaEmpresa('delete', '/empresa/zonas/{id}', 'Borrar una zona sin personal', [204, 'Zona borrada'], {
    respuestas: { ...nf('Zona'), 409: { descripcion: 'La zona tiene personal', esquema: esquemaError } },
  }),
  rutaEmpresa('get', '/empresa/servicios', 'Categorías que ofrece la empresa con su precio y duración', [200, 'Servicios', lista(esquemaServicioEmpresa, 'ListaServiciosEmpresa')]),
  rutaEmpresa('put', '/empresa/servicios/{id}', 'Ofrecer una categoría o cambiar su precio y duración (no afecta reservas existentes)', [200, 'Servicio', esquemaServicioEmpresa], {
    cuerpo: esquemaPrecioServicio, ejemplo: { precioCentavos: 250_000, duracionMinutos: 180 }, respuestas: nf('Categoría'),
  }),
  rutaEmpresa('delete', '/empresa/servicios/{id}', 'Dejar de ofrecer una categoría', [204, 'Servicio retirado'], { respuestas: nf('Servicio') }),
  rutaEmpresa('get', '/empresa/servicios-adicionales', 'Servicios adicionales que ofrece la empresa', [200, 'Adicionales', lista(esquemaAdicionalEmpresa, 'ListaAdicionalesEmpresa')]),
  rutaEmpresa('put', '/empresa/servicios-adicionales/{id}', 'Ofrecer un adicional o cambiar su precio', [200, 'Adicional', esquemaAdicionalEmpresa], {
    cuerpo: esquemaPrecioAdicional, ejemplo: { precioCentavos: 50_000 }, respuestas: nf('Servicio adicional'),
  }),
  rutaEmpresa('delete', '/empresa/servicios-adicionales/{id}', 'Dejar de ofrecer un adicional', [204, 'Adicional retirado'], { respuestas: nf('Servicio adicional') }),
  rutaEmpresa('get', '/empresa/verificacion', 'Estado e historial de la verificación (también con la empresa pendiente)', [200, 'Verificación', esquemaVerificacionEmpresa]),
  rutaEmpresa('post', '/empresa/verificacion/documentos', 'Reenviar los documentos de verificación (pendiente o tras un rechazo)', [201, 'Envío registrado', esquemaVerificacionEmpresa], {
    archivos: DOCUMENT_FIELDS, respuestas: { 409: { descripcion: 'La empresa ya está certificada', esquema: esquemaError } },
  }),
];
/** Empresa: equipo (CP4.2, §6.2, D-31). */
const RUTAS_EQUIPO: readonly RutaDocumentada[] = [
  rutaEmpresa('get', '/empresa/responsables', 'Responsables de la empresa', [200, 'Responsables', lista(esquemaResponsable, 'ListaResponsables')]),
  rutaEmpresa('post', '/empresa/responsables', 'Invitar a un responsable (queda invitado; se activa en su primer acceso, D-30)', [201, 'Responsable invitado', esquemaResponsable], {
    cuerpo: esquemaInvitarResponsable,
    ejemplo: { nombres: 'Luis', apellidos: 'Pérez', correo: 'luis@limpia.do', contrasena: 'Ejemplo2026', versionPolitica: '1.0' },
    respuestas: { 409: { descripcion: 'No se pudo crear la cuenta con esos datos', esquema: esquemaError } },
  }),
  rutaEmpresa('get', '/empresa/personal', 'Personal de la empresa (asignable: verificado, activo y disponible)', [200, 'Personal', lista(esquemaPersonal, 'ListaPersonal')]),
  rutaEmpresa('post', '/empresa/personal', 'Crear un personal en una zona de la empresa con categorías, horario y documentos (D-31); queda pendiente de verificación', [201, 'Personal creado', esquemaDetallePersonal], {
    cuerpo: esquemaNuevoPersonal,
    ejemplo: {
      nombres: 'Ana', apellidos: 'Gómez', correo: 'ana@limpia.do', contrasena: 'Ejemplo2026', versionPolitica: '1.0',
      idZona: '00000000-0000-4000-8000-000000000001', categorias: ['00000000-0000-4000-8000-000000000002'],
      horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }],
    },
    archivos: STAFF_DOCUMENT_FIELDS,
    respuestas: { 400: { descripcion: 'La zona no es de la empresa, horario o documentos inválidos', esquema: esquemaError } },
  }),
  rutaEmpresa('get', '/empresa/personal/{id}', 'Detalle del personal: categorías, horario y verificaciones', [200, 'Personal', esquemaDetallePersonal], { respuestas: nf('Personal') }),
  rutaEmpresa('patch', '/empresa/personal/{id}', 'Editar datos, zona, disponibilidad, categorías y horario', [200, 'Personal', esquemaDetallePersonal], {
    cuerpo: esquemaCambioPersonal, ejemplo: { estadoDisponibilidad: 'vacaciones' }, respuestas: nf('Personal'),
  }),
  rutaEmpresa('patch', '/empresa/personal/{id}/credenciales', 'Cambiar el correo o la contraseña del personal (jerarquía §6.2)', [204, 'Credenciales cambiadas'], {
    cuerpo: esquemaCredencialesPersonal, ejemplo: { contrasena: 'Nueva2026x' }, respuestas: nf('Personal'),
  }),
  rutaEmpresa('post', '/empresa/personal/{id}/suspender', 'Suspender al personal', [204, 'Suspendido'], { respuestas: nf('Personal') }),
  rutaEmpresa('post', '/empresa/personal/{id}/reactivar', 'Reactivar al personal', [204, 'Reactivado'], { respuestas: nf('Personal') }),
  rutaEmpresa('delete', '/empresa/personal/{id}', 'Eliminar al personal (D-22: con historial se anonimiza)', [200, 'Resultado', esquemaResultadoEliminacion], { respuestas: nf('Personal') }),
  rutaEmpresa('post', '/empresa/personal/{id}/documentos', 'Reenviar los documentos del personal mientras no esté verificado (D-31)', [201, 'Envío registrado', esquemaDetallePersonal], {
    archivos: STAFF_DOCUMENT_FIELDS, respuestas: { ...nf('Personal'), 409: { descripcion: 'El personal ya está verificado', esquema: esquemaError } },
  }),
];
/** Empresa: agenda y cupos (CP4.3, RF-04, RF-08). */
const RUTAS_AGENDA: readonly RutaDocumentada[] = [
  rutaEmpresa('get', '/empresa/cupos', 'Cupos de la empresa en un rango (por defecto, los próximos 31 días)', [200, 'Página de cupos', esquemaPaginaCupos], {
    consulta: esquemaConsultaCuposEmpresa, respuestas: { 400: { descripcion: 'Rango inválido (máximo 31 días)', esquema: esquemaError } },
  }),
  rutaEmpresa('post', '/empresa/cupos', 'Abrir un cupo futuro (sin repetir una franja exacta)', [201, 'Cupo creado', esquemaCupoEmpresa], {
    cuerpo: esquemaNuevoCupo, ejemplo: { inicio: '2030-01-07T13:00:00.000Z', fin: '2030-01-07T16:00:00.000Z', capacidad: 2 },
    respuestas: { 409: { descripcion: 'Ya hay un cupo en esa franja', esquema: esquemaError } },
  }),
  rutaEmpresa('patch', '/empresa/cupos/{id}', 'Cambiar la capacidad o el horario de un cupo', [200, 'Cupo', esquemaCupoEmpresa], {
    cuerpo: esquemaCambioCupo, ejemplo: { capacidad: 3 },
    respuestas: { ...nf('Cupo'), 409: { descripcion: 'Capacidad menor que los ocupados, cupo con reservas, pasado o franja repetida', esquema: esquemaError } },
  }),
  rutaEmpresa('delete', '/empresa/cupos/{id}', 'Borrar un cupo sin reservas', [204, 'Cupo borrado'], {
    respuestas: { ...nf('Cupo'), 409: { descripcion: 'El cupo tiene reservas', esquema: esquemaError } },
  }),
  rutaEmpresa('get', '/empresa/agenda', 'Agenda: cupos con capacidad, ocupación, reservas en curso, personal asignado y las que faltan por asignar', [200, 'Agenda', esquemaAgenda], {
    consulta: esquemaConsultaAgenda, respuestas: { 400: { descripcion: 'Rango inválido (máximo 31 días)', esquema: esquemaError } },
  }),
];
/** Empresa: reservas confirmadas, asignación y cancelación (CP4.4, RF-08, D-29, RS-18). */
const RUTAS_RESERVAS_EMPRESA: readonly RutaDocumentada[] = [
  rutaEmpresa('get', '/empresa/reservas', 'Reservas de la empresa: confirmadas y posteriores (nunca agendadas; sin aceptar ni rechazar)', [200, 'Página de reservas', esquemaPaginaReservasEmpresa], {
    consulta: esquemaConsultaReservasEmpresa,
  }),
  rutaEmpresa('get', '/empresa/reservas/{id}', 'Detalle con desglose, comisión y neto, y personal sugerido; dirección completa desde confirmada (RS-18)', [200, 'Reserva', esquemaReservaEmpresa], {
    respuestas: nf('Reserva'),
  }),
  rutaEmpresa('post', '/empresa/reservas/{id}/asignar', 'Primera asignación de personal (RN-04 y disponibilidad); seguimiento asignado y outbox personal_asignado', [200, 'Reserva asignada', esquemaReservaEmpresa], {
    cuerpo: esquemaAsignar, ejemplo: { idPersonal: '00000000-0000-4000-8000-000000000001' },
    respuestas: { ...nf('Reserva'), 409: { descripcion: 'Ya asignada, no confirmada, o personal no verificado, de otra empresa, no disponible u ocupado', esquema: esquemaError } },
  }),
  rutaEmpresa('post', '/empresa/reservas/{id}/reasignar', 'Reasignar (D-29): solo tras la confirmación de recepción y mientras siga confirmada', [200, 'Reserva reasignada', esquemaReservaEmpresa], {
    cuerpo: esquemaReasignar, ejemplo: { idPersonal: '00000000-0000-4000-8000-000000000001', motivo: 'El personal se enfermó' },
    respuestas: { ...nf('Reserva'), 409: { descripcion: 'Antes de la confirmación de recepción, desde en_camino o personal no asignable', esquema: esquemaError } },
  }),
  rutaEmpresa('post', '/empresa/reservas/{id}/cancelar', 'Cancelar por falta de personal (solo confirmada): libera el cupo y reembolsa el 100 %', [200, 'Reserva cancelada', esquemaReservaEmpresa], {
    cuerpo: esquemaCancelarEmpresa, ejemplo: { motivo: 'No hay personal disponible' },
    respuestas: { ...nf('Reserva'), 409: { descripcion: 'La reserva no está confirmada (por ejemplo, ya va en camino)', esquema: esquemaError } },
  }),
];
/** Empresa: métricas, pagos, reseñas y tickets (CP4.5). */
const RUTAS_EMPRESA_INFORMES: readonly RutaDocumentada[] = [
  rutaEmpresa('get', '/empresa/metricas', 'Métricas: servicios por categoría, ingresos brutos y netos, ticket promedio, tendencia de calificación, puntualidad y recompra (JSON o CSV)', [200, 'Métricas (o text/csv con formato=csv)', esquemaMetricas], {
    consulta: esquemaConsultaMetricas, respuestas: { 400: { descripcion: 'Rango inválido (máximo 366 días)', esquema: esquemaError } },
  }),
  rutaEmpresa('get', '/empresa/pagos', 'Pagos de las reservas de la empresa, con comisión, neto y estado de liquidación', [200, 'Página de pagos', esquemaPaginaPagosEmpresa], {
    consulta: esquemaConsultaPagosEmpresa,
  }),
  rutaEmpresa('get', '/empresa/resenas', 'Reseñas de las reservas de la empresa', [200, 'Página de reseñas', esquemaPaginaResenasEmpresa], { consulta: esquemaConsultaResenasEmpresa }),
  rutaEmpresa('post', '/empresa/resenas/{id}/reportar', 'Reportar una reseña: pasa a reportada y sigue contando hasta que un administrador la oculte', [204, 'Reportada'], {
    respuestas: { ...nf('Reseña'), 409: { descripcion: 'Ya reportada u oculta', esquema: esquemaError } },
  }),
  rutaEmpresa('get', '/empresa/tickets', 'Tickets de la empresa: los propios y los de sus reservas', [200, 'Página de tickets', esquemaPaginaTickets], { consulta: esquemaConsultaTickets }),
  rutaEmpresa('post', '/empresa/tickets', 'Abrir un ticket propio (reserva opcional de la empresa)', [201, 'Ticket creado', esquemaTicket], {
    cuerpo: esquemaNuevoTicket, ejemplo: { tipo: 'cobro_incorrecto', descripcion: 'La liquidación de la semana no cuadra' },
    respuestas: nf('Reserva'),
  }),
  rutaEmpresa('get', '/empresa/tickets/{id}', 'Detalle de un ticket con su hilo', [200, 'Ticket', esquemaTicket], { respuestas: nf('Ticket') }),
  rutaEmpresa('post', '/empresa/tickets/{id}/mensajes', 'Responder en un ticket', [201, 'Mensaje creado', esquemaMensajeTicket], {
    cuerpo: esquemaNuevoMensaje, ejemplo: { contenido: 'Adjuntamos el detalle en este mensaje' },
    respuestas: { ...nf('Ticket'), 409: { descripcion: 'El ticket está resuelto', esquema: esquemaError } },
  }),
];
/** Ruta del personal con sus errores habituales (401 y 403: otro rol o personal sin verificar). */
function rutaPersonal(metodo: Metodo, camino: string, resumen: string, ok: [number, string, z.ZodType?], extra: Partial<RutaDocumentada> = {}): RutaDocumentada {
  const [codigo, descripcion, esquema] = ok;
  return {
    metodo, camino, resumen, etiqueta: 'personal', publica: false, ...extra,
    respuestas: {
      [codigo]: { descripcion, ...(esquema ? { esquema } : {}) },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Solo personal verificado', esquema: esquemaError },
      ...extra.respuestas,
    },
  };
}

const conflicto = (descripcion: string) => ({ 409: { descripcion, esquema: esquemaError } });
const asignacionNoEncontrada = { 404: { descripcion: 'Asignación no encontrada o de otro personal', esquema: esquemaError } };

/** Personal: asignaciones, acciones en campo e incidencias (CP5.1, RF-11, §7.1). Sin aceptar ni rechazar; sin coordenadas. */
const RUTAS_PERSONAL: readonly RutaDocumentada[] = [
  rutaPersonal('get', '/personal/asignaciones', 'Asignaciones propias (más próximas primero)', [200, 'Página de asignaciones', esquemaPaginaAsignaciones], {
    consulta: esquemaConsultaAsignaciones,
  }),
  rutaPersonal('get', '/personal/asignaciones/{id}', 'Detalle de una asignación propia: dirección completa e indicaciones (RS-18)', [200, 'Asignación', esquemaAsignacion], {
    respuestas: asignacionNoEncontrada,
  }),
  rutaPersonal('post', '/personal/asignaciones/{id}/confirmar-recepcion', 'Confirmar la recepción de la asignación (no se acepta ni se rechaza)', [200, 'Recepción confirmada', esquemaAsignacion], {
    respuestas: { ...asignacionNoEncontrada, ...conflicto('No está confirmada o ya se había confirmado la recepción') },
  }),
  rutaPersonal('post', '/personal/asignaciones/{id}/iniciar-trayecto', 'Iniciar el trayecto con la ETA: pasa a en_camino (exige la recepción confirmada)', [200, 'En camino', esquemaAsignacion], {
    cuerpo: esquemaIniciarTrayecto, ejemplo: { etaMinutos: 20 },
    respuestas: { ...asignacionNoEncontrada, ...conflicto('Sin la recepción confirmada o fuera de confirmada') },
  }),
  rutaPersonal('post', '/personal/asignaciones/{id}/registrar-llegada', 'Registrar la llegada: pasa a en_ejecucion (hitos llegada e inicio_limpieza)', [200, 'En ejecución', esquemaAsignacion], {
    respuestas: { ...asignacionNoEncontrada, ...conflicto('El trayecto no está iniciado') },
  }),
  rutaPersonal('post', '/personal/asignaciones/{id}/completar', 'Completar con 1 a 5 fotos de evidencia (JPG o PNG, sin EXIF) y notas de cierre', [200, 'Completada', esquemaAsignacion], {
    archivosVarios: { [EVIDENCE_FIELD]: { minimo: 1, maximo: EVIDENCE_MAX } }, textos: esquemaCompletar,
    respuestas: { ...asignacionNoEncontrada, ...conflicto('El servicio no está en ejecución') },
  }),
  rutaPersonal('post', '/personal/asignaciones/{id}/incidencias', 'Reportar una incidencia en camino o durante el servicio', [201, 'Incidencia registrada', esquemaIncidencia], {
    cuerpo: esquemaNuevaIncidencia, ejemplo: { tipo: 'cliente_ausente', descripcion: 'Nadie abre la puerta' },
    respuestas: { ...asignacionNoEncontrada, ...conflicto('La reserva no está en camino ni en ejecución') },
  }),
  rutaPersonal('get', '/personal/incidencias', 'Incidencias reportadas por el personal', [200, 'Página de incidencias', esquemaPaginaIncidencias], {
    consulta: esquemaConsultaIncidencias,
  }),
  rutaPersonal('post', '/personal/documentos', 'Reemplazar la cédula y los antecedentes mientras no esté verificado (D-31; también sin verificar)', [201, 'Envío registrado', esquemaDetallePersonal], {
    archivos: STAFF_DOCUMENT_FIELDS, respuestas: conflicto('El personal ya está verificado'),
  }),
];

/** Ruta de administración con sus errores habituales (401; 403 por nivel o sin aal2, D-34). */
function rutaAdmin(metodo: Metodo, camino: string, resumen: string, niveles: string, ok: [number, string, z.ZodType?], extra: Partial<RutaDocumentada> = {}): RutaDocumentada {
  const [codigo, descripcion, esquema] = ok;
  return {
    metodo, camino, resumen: `${resumen} (${niveles}; aal2)`, etiqueta: 'admin', publica: false, ...extra,
    respuestas: {
      [codigo]: { descripcion, ...(esquema ? { esquema } : {}) },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Nivel no permitido o sesión sin aal2', esquema: esquemaError },
      ...extra.respuestas,
    },
  };
}

const CERTIFICAN = 'superadmin y operaciones';
const empresaNoEncontrada = { 404: { descripcion: 'Empresa no encontrada', esquema: esquemaError } };
const verificacionNoEncontrada = { 404: { descripcion: 'Verificación no encontrada', esquema: esquemaError } };

/** Administración: certificación de empresas y verificación de personal (CP6.1, RF-12). */
const RUTAS_ADMIN_CERTIFICACION: readonly RutaDocumentada[] = [
  rutaAdmin('get', '/admin/empresas', 'Empresas por estado', CERTIFICAN, [200, 'Página de empresas', esquemaPaginaEmpresasAdmin], { consulta: esquemaConsultaEmpresasAdmin }),
  rutaAdmin('get', '/admin/empresas/{id}', 'Empresa con zonas, responsables y envíos de verificación (documentos solo por id y tipo)', CERTIFICAN, [200, 'Empresa', esquemaEmpresaAdmin], {
    respuestas: empresaNoEncontrada,
  }),
  rutaAdmin('post', '/admin/empresas/{id}/certificar', 'Certificar: aprueba el envío vigente y activa a los responsables invitados (D-30)', CERTIFICAN, [200, 'Empresa certificada', esquemaEmpresaAdmin], {
    respuestas: { ...empresaNoEncontrada, ...conflicto('No está pendiente o no tiene un envío pendiente') },
  }),
  rutaAdmin('post', '/admin/empresas/{id}/rechazar', 'Rechazar el envío vigente con observaciones (la empresa sigue pendiente)', CERTIFICAN, [200, 'Envío rechazado', esquemaEmpresaAdmin], {
    cuerpo: esquemaObservaciones, ejemplo: { observaciones: 'La póliza está vencida' },
    respuestas: { ...empresaNoEncontrada, ...conflicto('No está pendiente o no tiene un envío pendiente') },
  }),
  rutaAdmin('post', '/admin/empresas/{id}/suspender', 'Suspender una empresa certificada (queda de solo lectura, D-30)', CERTIFICAN, [200, 'Empresa suspendida', esquemaEmpresaAdmin], {
    cuerpo: esquemaMotivoSuspension, ejemplo: { motivo: 'Quejas repetidas sin resolver' },
    respuestas: { ...empresaNoEncontrada, ...conflicto('La empresa no está certificada') },
  }),
  rutaAdmin('post', '/admin/empresas/{id}/reactivar', 'Reactivar una empresa suspendida', CERTIFICAN, [200, 'Empresa reactivada', esquemaEmpresaAdmin], {
    respuestas: { ...empresaNoEncontrada, ...conflicto('La empresa no está suspendida') },
  }),
  rutaAdmin('get', '/admin/verificaciones', 'Envíos de verificación de empresas y personal (los más antiguos primero)', CERTIFICAN, [200, 'Página de verificaciones', esquemaPaginaVerificaciones], {
    consulta: esquemaConsultaVerificaciones,
  }),
  rutaAdmin('get', '/admin/verificaciones/personal/{id}', 'Envío de verificación de un personal con sus documentos e historial', CERTIFICAN, [200, 'Verificación', esquemaVerificacionPersonalAdmin], {
    respuestas: verificacionNoEncontrada,
  }),
  rutaAdmin('post', '/admin/verificaciones/personal/{id}/aprobar', 'Aprobar: el personal pasa a verificado (RN-04)', CERTIFICAN, [200, 'Verificación aprobada', esquemaVerificacionPersonalAdmin], {
    respuestas: { ...verificacionNoEncontrada, ...conflicto('Ya decidido o hay un envío más reciente') },
  }),
  rutaAdmin('post', '/admin/verificaciones/personal/{id}/rechazar', 'Rechazar con observaciones: el personal pasa a rechazado y puede reenviar (D-31)', CERTIFICAN, [200, 'Verificación rechazada', esquemaVerificacionPersonalAdmin], {
    cuerpo: esquemaObservaciones, ejemplo: { observaciones: 'La cédula no es legible' },
    respuestas: { ...verificacionNoEncontrada, ...conflicto('Ya decidido o hay un envío más reciente') },
  }),
  rutaAdmin('get', '/admin/documentos/{tipo}/{id}/url', 'URL firmada de 5 minutos de un documento (tipo empresa o personal); cada lectura queda en la bitácora (RS-15/16)', CERTIFICAN, [200, 'URL firmada', esquemaUrlDocumento], {
    respuestas: { 404: { descripcion: 'Documento no encontrado', esquema: esquemaError } },
  }),
];

const cuentaNoEncontrada = { 404: { descripcion: 'Cuenta no encontrada (rol o id)', esquema: esquemaError } };
const jerarquia = (descripcion: string) => ({ 403: { descripcion, esquema: esquemaError } });

/** Administración: cuentas y administradores (CP6.2, §6.2). */
const RUTAS_ADMIN_CUENTAS: readonly RutaDocumentada[] = [
  rutaAdmin('get', '/admin/cuentas', 'Cuentas de los cuatro roles, con filtro por rol, estado y texto', 'superadmin, operaciones y soporte', [200, 'Página de cuentas', esquemaPaginaCuentas], {
    consulta: esquemaConsultaCuentas,
  }),
  rutaAdmin('get', '/admin/cuentas/{rol}/{id}', 'Una cuenta con sus tickets (incluidas las disputas de cobro), incidencias y reservas', 'superadmin, operaciones y soporte', [200, 'Cuenta', esquemaCuenta], {
    respuestas: cuentaNoEncontrada,
  }),
  rutaAdmin('post', '/admin/cuentas/{rol}/{id}/suspender', 'Suspender (ban en Auth y estado en la base; jerarquía de §6.2)', 'superadmin y operaciones', [200, 'Cuenta suspendida', esquemaCuenta], {
    respuestas: { ...cuentaNoEncontrada, ...jerarquia('Nivel no permitido, sin aal2 o fuera de la jerarquía'), ...conflicto('Último responsable activo de la empresa') },
  }),
  rutaAdmin('post', '/admin/cuentas/{rol}/{id}/reactivar', 'Reactivar una cuenta suspendida', 'superadmin y operaciones', [200, 'Cuenta reactivada', esquemaCuenta], {
    respuestas: { ...cuentaNoEncontrada, ...jerarquia('Nivel no permitido, sin aal2 o fuera de la jerarquía') },
  }),
  rutaAdmin('patch', '/admin/cuentas/{rol}/{id}/credenciales', 'Cambiar el correo o la contraseña de otra cuenta (jerarquía de §6.2)', 'superadmin y operaciones', [204, 'Credenciales cambiadas'], {
    cuerpo: esquemaCredencialesCuenta, ejemplo: { contrasena: 'NuevaClave2026' },
    respuestas: { ...cuentaNoEncontrada, ...jerarquia('Nivel no permitido, sin aal2 o fuera de la jerarquía'), ...conflicto('El correo no se pudo cambiar') },
  }),
  rutaAdmin('delete', '/admin/cuentas/{rol}/{id}', 'Eliminar (D-22: con historial se anonimiza; la credencial siempre se borra)', 'superadmin y operaciones', [200, 'Resultado', esquemaResultadoEliminacionCuenta], {
    respuestas: { ...cuentaNoEncontrada, ...jerarquia('Nivel no permitido, sin aal2 o fuera de la jerarquía'), ...conflicto('Último responsable activo de la empresa') },
  }),
  rutaAdmin('post', '/admin/administradores', 'Crear un administrador de operaciones, soporte o finanzas (nunca superadmin)', 'solo superadmin', [201, 'Administrador creado', esquemaCuenta], {
    cuerpo: esquemaNuevoAdministrador,
    ejemplo: { nombres: 'Luis', apellidos: 'Mena', correo: 'luis@poppins.do', contrasena: 'Ejemplo2026', nivel: 'soporte', versionPolitica: '1.0' },
    respuestas: conflicto('No se pudo crear la cuenta con esos datos'),
  }),
  rutaAdmin('patch', '/admin/administradores/{id}/nivel', 'Cambiar el nivel de un administrador; un superadmin solo se degrada a sí mismo y nunca si es el último', 'solo superadmin', [200, 'Administrador', esquemaCuenta], {
    cuerpo: esquemaNivelAdministrador, ejemplo: { nivel: 'finanzas' },
    respuestas: { ...cuentaNoEncontrada, ...conflicto('Es el último superadmin') },
  }),
];

const TODOS = 'todos los niveles';
const FINANZAS = 'superadmin y finanzas';
const pagoNoEncontrado = { 404: { descripcion: 'Pago no encontrado', esquema: esquemaError } };

/** Administración: pagos, reembolsos, liquidaciones, conciliación y comisión (CP6.3, RN-17). */
const RUTAS_ADMIN_PAGOS: readonly RutaDocumentada[] = [
  rutaAdmin('get', '/admin/pagos', 'Pagos por estado y fecha de creación', TODOS, [200, 'Página de pagos', esquemaPaginaPagosAdmin], { consulta: esquemaConsultaPagosAdmin }),
  rutaAdmin('get', '/admin/pagos/conciliacion', 'Conciliación de un día: cada pago cobrado contra lo que responde la pasarela', FINANZAS, [200, 'Conciliación', esquemaConciliacion], {
    consulta: esquemaConsultaConciliacion, respuestas: { 503: { descripcion: 'La pasarela no responde', esquema: esquemaError } },
  }),
  rutaAdmin('get', '/admin/pagos/{id}', 'Un pago con sus intentos (sin tokens)', TODOS, [200, 'Pago', esquemaPagoAdmin], { respuestas: pagoNoEncontrado }),
  rutaAdmin('post', '/admin/pagos/{id}/reembolsar', 'Reembolso parcial o total contra la pasarela; comisión y neto se recalculan sobre lo retenido (§7.4); el acumulado nunca supera lo cobrado y el pago no se borra', FINANZAS, [200, 'Pago reembolsado', esquemaPagoAdmin], {
    cuerpo: esquemaReembolso, ejemplo: { montoCentavos: 50_000, motivo: 'Servicio incompleto' },
    respuestas: {
      ...pagoNoEncontrado, ...conflicto('Excede lo cobrado, el pago no está aprobado, ya está liquidado o la pasarela lo rechazó'),
      503: { descripcion: 'La pasarela no responde', esquema: esquemaError },
    },
  }),
  rutaAdmin('get', '/admin/reembolsos/pendientes', 'Reembolsos que el worker aún no pudo procesar ante la pasarela', FINANZAS, [200, 'Página de reembolsos pendientes', esquemaPaginaReembolsosPendientes], {
    consulta: esquemaConsultaPagina,
  }),
  rutaAdmin('post', '/admin/liquidaciones', 'Liquidar pagos aprobados de reservas completadas (todos o ninguno)', FINANZAS, [200, 'Pagos liquidados', esquemaResultadoLiquidacion], {
    cuerpo: esquemaLiquidacion, ejemplo: { idsPago: ['00000000-0000-4000-8000-000000000001'] },
    respuestas: conflicto('Algún pago no es liquidable (lista en detalles)'),
  }),
  rutaAdmin('patch', '/admin/empresas/{id}/comision', 'Comisión propia de la empresa (porcentaje) o null para la general (D-26)', FINANZAS, [200, 'Comisión', esquemaComisionEmpresa], {
    cuerpo: esquemaComision, ejemplo: { tasaComision: 12.5 }, respuestas: empresaNoEncontrada,
  }),
];

const SOPORTE = 'superadmin, operaciones y soporte';
const ticketNoEncontrado = { 404: { descripcion: 'Ticket no encontrado', esquema: esquemaError } };

/** Administración: soporte, disputas, moderación e incidencias (CP6.4, RF-13). */
const RUTAS_ADMIN_SOPORTE: readonly RutaDocumentada[] = [
  rutaAdmin('get', '/admin/tickets', 'Tickets por estado, prioridad y SLA (vencido o por vencer en 4 horas)', SOPORTE, [200, 'Página de tickets', esquemaPaginaTicketsAdmin], {
    consulta: esquemaConsultaTicketsAdmin,
  }),
  rutaAdmin('get', '/admin/tickets/{id}', 'Un ticket con su hilo', SOPORTE, [200, 'Ticket', esquemaTicketAdmin], { respuestas: ticketNoEncontrado }),
  rutaAdmin('post', '/admin/tickets/{id}/asignar', 'Asignar el ticket (a quien llama si no se indica otro administrador): pasa a en_proceso', SOPORTE, [200, 'Ticket', esquemaTicketAdmin], {
    cuerpo: esquemaAsignarTicket, ejemplo: {}, respuestas: { ...ticketNoEncontrado, ...conflicto('El ticket está resuelto') },
  }),
  rutaAdmin('post', '/admin/tickets/{id}/mensajes', 'Responder: pasa a respondido y avisa a quien lo abrió (ticket_respondido)', SOPORTE, [201, 'Mensaje creado', esquemaMensajeTicket], {
    cuerpo: esquemaNuevoMensaje, ejemplo: { contenido: 'Ya revisamos el cobro y procesamos el ajuste' },
    respuestas: { ...ticketNoEncontrado, ...conflicto('El ticket está resuelto') },
  }),
  rutaAdmin('post', '/admin/tickets/{id}/resolver', 'Resolver con la resolución: pasa a resuelto con fecha', SOPORTE, [200, 'Ticket resuelto', esquemaTicketAdmin], {
    cuerpo: esquemaResolverTicket, ejemplo: { resolucion: 'Se reembolsó la diferencia' },
    respuestas: { ...ticketNoEncontrado, ...conflicto('El ticket ya está resuelto') },
  }),
  rutaAdmin('post', '/admin/reservas/{id}/cancelar', 'Cancelar por intervención desde confirmada o en camino: libera el cupo y reembolsa el 100 % (§7.4)', SOPORTE, [200, 'Reserva cancelada', esquemaReservaCanceladaAdmin], {
    cuerpo: esquemaCancelarReservaAdmin, ejemplo: { motivo: 'La empresa no se presentó' },
    respuestas: { 404: { descripcion: 'Reserva no encontrada', esquema: esquemaError }, ...conflicto('En ejecución, completada o cancelada: la vía es el ticket') },
  }),
  rutaAdmin('get', '/admin/resenas', 'Reseñas por estado de moderación (por ejemplo, las reportadas)', SOPORTE, [200, 'Página de reseñas', esquemaPaginaResenasAdmin], {
    consulta: esquemaConsultaResenasAdmin,
  }),
  rutaAdmin('post', '/admin/resenas/{id}/moderar', 'Moderar: oculta sale de la reputación y del perfil público; visible vuelve (M-004)', SOPORTE, [200, 'Reseña', esquemaResenaAdmin], {
    cuerpo: esquemaModerarResena, ejemplo: { estado: 'oculta' }, respuestas: { 404: { descripcion: 'Reseña no encontrada', esquema: esquemaError } },
  }),
  rutaAdmin('get', '/admin/incidencias', 'Incidencias del personal por estado', SOPORTE, [200, 'Página de incidencias', esquemaPaginaIncidenciasAdmin], {
    consulta: esquemaConsultaIncidenciasAdmin,
  }),
  rutaAdmin('patch', '/admin/incidencias/{id}', 'Cambiar el estado de una incidencia (resuelta fija la fecha de resolución)', SOPORTE, [200, 'Incidencia', esquemaIncidenciaAdmin], {
    cuerpo: esquemaEstadoIncidencia, ejemplo: { estado: 'en_revision' }, respuestas: { 404: { descripcion: 'Incidencia no encontrada', esquema: esquemaError } },
  }),
];

const CATALOGO = 'superadmin y operaciones';
const categoriaNoEncontrada = { 404: { descripcion: 'Categoría no encontrada', esquema: esquemaError } };
const adicionalNoEncontrado = { 404: { descripcion: 'Servicio adicional no encontrado', esquema: esquemaError } };

/** Administración: reportes, catálogo y bitácora (CP6.5). */
const RUTAS_ADMIN_REPORTES: readonly RutaDocumentada[] = [
  rutaAdmin('get', '/admin/reportes/{tipo}', 'Reporte de ingresos (por categoría y método), reservas por estado, calificaciones por mes o empresas por estado; JSON o CSV', TODOS, [200, 'Reporte (o text/csv con formato=csv)', esquemaReporte], {
    consulta: esquemaConsultaReporte,
    respuestas: { 400: { descripcion: 'Rango inválido (máximo 366 días)', esquema: esquemaError }, 404: { descripcion: 'Tipo de reporte desconocido', esquema: esquemaError } },
  }),
  rutaAdmin('get', '/admin/categorias', 'Categorías de servicio', CATALOGO, [200, 'Categorías', esquemaListaCategoriasAdmin]),
  rutaAdmin('post', '/admin/categorias', 'Crear una categoría', CATALOGO, [201, 'Categoría creada', esquemaCategoriaAdmin], {
    cuerpo: esquemaNuevaCategoria, ejemplo: { nombre: 'Limpieza profunda', duracionReferencialMinutos: 240 }, respuestas: conflicto('Nombre repetido'),
  }),
  rutaAdmin('get', '/admin/categorias/{id}', 'Una categoría', CATALOGO, [200, 'Categoría', esquemaCategoriaAdmin], { respuestas: categoriaNoEncontrada }),
  rutaAdmin('patch', '/admin/categorias/{id}', 'Editar una categoría', CATALOGO, [200, 'Categoría', esquemaCategoriaAdmin], {
    cuerpo: esquemaCambioCategoria, ejemplo: { descripcion: 'Incluye cocina y baños' }, respuestas: { ...categoriaNoEncontrada, ...conflicto('Nombre repetido') },
  }),
  rutaAdmin('delete', '/admin/categorias/{id}', 'Borrar una categoría que nadie usa (ni empresas, ni reservas, ni personal)', CATALOGO, [204, 'Categoría borrada'], {
    respuestas: { ...categoriaNoEncontrada, ...conflicto('La categoría está en uso') },
  }),
  rutaAdmin('get', '/admin/servicios-adicionales', 'Servicios adicionales', CATALOGO, [200, 'Adicionales', esquemaListaAdicionalesAdmin]),
  rutaAdmin('post', '/admin/servicios-adicionales', 'Crear un servicio adicional', CATALOGO, [201, 'Adicional creado', esquemaAdicionalAdmin], {
    cuerpo: esquemaAdicional, ejemplo: { nombre: 'Limpieza de nevera' }, respuestas: conflicto('Nombre repetido'),
  }),
  rutaAdmin('get', '/admin/servicios-adicionales/{id}', 'Un servicio adicional', CATALOGO, [200, 'Adicional', esquemaAdicionalAdmin], { respuestas: adicionalNoEncontrado }),
  rutaAdmin('patch', '/admin/servicios-adicionales/{id}', 'Renombrar un servicio adicional', CATALOGO, [200, 'Adicional', esquemaAdicionalAdmin], {
    cuerpo: esquemaAdicional, ejemplo: { nombre: 'Limpieza de horno' }, respuestas: { ...adicionalNoEncontrado, ...conflicto('Nombre repetido') },
  }),
  rutaAdmin('delete', '/admin/servicios-adicionales/{id}', 'Borrar un servicio adicional que nadie ofrece ni reservó', CATALOGO, [204, 'Adicional borrado'], {
    respuestas: { ...adicionalNoEncontrado, ...conflicto('El servicio adicional está en uso') },
  }),
  rutaAdmin('get', '/admin/bitacora', 'Bitácora de acciones de administradores, paginada', 'solo superadmin', [200, 'Página de la bitácora', esquemaPaginaBitacora], {
    consulta: esquemaConsultaBitacora,
  }),
];

/** Ruta de cuenta para todos los roles (401; 403 por cuenta inactiva o personal sin verificar). */
function rutaCuenta(metodo: Metodo, camino: string, resumen: string, ok: [number, string, z.ZodType?], extra: Partial<RutaDocumentada> = {}): RutaDocumentada {
  const [codigo, descripcion, esquema] = ok;
  return {
    metodo, camino, resumen, etiqueta: 'cuenta', publica: false, ...extra,
    respuestas: {
      [codigo]: { descripcion, ...(esquema ? { esquema } : {}) },
      401: { descripcion: 'Sin sesión válida', esquema: esquemaError },
      403: { descripcion: 'Sin acceso con esta cuenta', esquema: esquemaError },
      ...extra.respuestas,
    },
  };
}

/** Notificaciones propias (CP7.1, RF-09). */
const RUTAS_NOTIFICACIONES: readonly RutaDocumentada[] = [
  rutaCuenta('get', '/notificaciones', 'Notificaciones propias: las no leídas primero', [200, 'Página de notificaciones', esquemaPaginaNotificaciones], {
    consulta: esquemaConsultaNotificaciones,
  }),
  rutaCuenta('patch', '/notificaciones/{id}/leida', 'Marcar una notificación propia como leída', [204, 'Leída'], {
    respuestas: { 404: { descripcion: 'Notificación no encontrada o ajena', esquema: esquemaError } },
  }),
  rutaCuenta('post', '/notificaciones/leer-todas', 'Marcar todas las notificaciones propias como leídas', [200, 'Cantidad marcada', esquemaLeerTodas]),
];

export const RUTAS_DOCUMENTADAS: readonly RutaDocumentada[] = [
  ...RUTAS_DATOS_HOGAR,
  ...RUTAS_RESERVAS,
  ...RUTAS_PAGOS,
  ...RUTAS_TICKETS,
  ...RUTAS_SEGUIMIENTO,
  ...RUTAS_RESENAS,
  ...RUTAS_EMPRESA_PERFIL,
  ...RUTAS_EQUIPO,
  ...RUTAS_AGENDA,
  ...RUTAS_RESERVAS_EMPRESA,
  ...RUTAS_EMPRESA_INFORMES,
  ...RUTAS_PERSONAL,
  ...RUTAS_ADMIN_CERTIFICACION,
  ...RUTAS_ADMIN_CUENTAS,
  ...RUTAS_ADMIN_PAGOS,
  ...RUTAS_ADMIN_SOPORTE,
  ...RUTAS_ADMIN_REPORTES,
  ...RUTAS_NOTIFICACIONES,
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
  const archivos = Object.fromEntries((ruta.archivos ?? []).map((a) => [a, { type: 'string', format: 'binary' }]));
  // Subida solo de archivos (sin JSON en `datos`): logo, reenvío de documentos, evidencias con sus textos.
  if (!ruta.cuerpo) {
    const varios = Object.fromEntries(Object.entries(ruta.archivosVarios ?? {}).map(([campo, { minimo, maximo }]) => [
      campo, { type: 'array', minItems: minimo, maxItems: maximo, items: { type: 'string', format: 'binary' } },
    ]));
    const textos = Object.fromEntries(Object.entries(ruta.textos?.shape ?? {}).map(([campo, esquema]) => {
      const json = z.toJSONSchema(esquema as z.ZodType, { target: 'draft-2020-12', unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
      delete json.$schema;
      return [campo, json];
    }));
    const required = [...(ruta.archivos ?? []), ...Object.entries(ruta.archivosVarios ?? {}).filter(([, v]) => v.minimo > 0).map(([campo]) => campo)];
    return { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required, properties: { ...archivos, ...varios, ...textos } } } } };
  }
  const schema = referencia(ruta.cuerpo, esquemas);
  const example = ruta.ejemplo === undefined ? {} : { example: ruta.ejemplo };
  if (!ruta.archivos) return { required: true, content: { 'application/json': { schema, ...example } } };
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
      ...(ruta.cuerpo || ruta.archivos || ruta.archivosVarios ? { requestBody: cuerpoDe(ruta, esquemas) } : {}),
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