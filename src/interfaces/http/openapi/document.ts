import { z } from 'zod';
import { errorSchema } from '../schemas/common/error.schema.js';
import {
  categoriesSchema, comparisonQuerySchema, slotsQuerySchema, profileQuerySchema, slotsSchema, companyDetailSchema,
  companiesPageSchema, addonServicesSchema, featuredCompaniesSchema,
} from '../schemas/catalog/catalog.schema.js';
import { settingsChangeSchema, settingsSchema } from '../schemas/admin/settings.schema.js';
import {
  adminBookingSchema, adminBookingsPageSchema, adminBookingsQuerySchema, assignStaffAdminBodySchema, bookingChangeAdminBodySchema, createdAdminBookingSchema,
  newAdminBookingBodySchema, rescheduleAdminBodySchema, rescheduledAdminBookingSchema, resolvedReviewAdminSchema, resolveReviewAdminBodySchema,
  suggestedStaffAdminSchema,
} from '../schemas/admin/bookings.schema.js';
import { bookingsQuerySchema, newBookingSchema, bookingsPageSchema, bookingSchema } from '../schemas/bookings/bookings.schema.js';
import { cancelSchema, trackingSchema, cancellationViewSchema } from '../schemas/bookings/follow-up.schema.js';
import { reviewsQuerySchema, newReviewSchema, reviewsPageSchema, reviewSchema, companyReviewsPublicPageSchema } from '../schemas/reviews/reviews.schema.js';
import {
  companyAddonSchema, companyProfileChangeSchema, zoneChangeSchema, newZoneSchema, companyProfileSchema, addonPriceSchema,
  servicePriceSchema, companyServiceSchema, companyVerificationSchema, zoneSchema, LOGO_FIELD,
} from '../schemas/company/company.schema.js';
import {
  ownAvailabilitySchema, staffChangeSchema, staffCredentialsSchema, staffDetailSchema, inviteManagerSchema, newStaffSchema,
  staffSchema, managerSchema, deletionResultSchema, STAFF_DOCUMENT_FIELDS, STAFF_PHOTO_FIELD,
} from '../schemas/company/team.schema.js';
import {
  scheduleSchema, slotChangeSchema, scheduleQuerySchema, companySlotsQuerySchema, companySlotSchema, newSlotSchema, slotsPageSchema,
} from '../schemas/company/schedule.schema.js';
import {
  assignSchema, cancelCompanySchema, companyBookingsQuerySchema, companyBookingsPageSchema, reassignSchema, companyBookingSchema,
} from '../schemas/company/company-bookings.schema.js';
import {
  metricsQuerySchema, companyPaymentsQuerySchema, companyReviewsQuerySchema, metricsSchema, companyPaymentsPageSchema,
  companyReviewsPageSchema, reportReviewBodySchema,
} from '../schemas/company/insights.schema.js';
import { healthStatusSchema } from '../schemas/health/health.schema.js';
import {
  adminCompaniesQuerySchema, verificationsQuerySchema, adminCompanySchema, suspensionReasonSchema, observationsSchema,
  adminCompaniesPageSchema, verificationsPageSchema, documentUrlSchema, adminStaffVerificationSchema,
} from '../schemas/admin/certification.schema.js';
import {
  accountsQuerySchema, accountCredentialsSchema, accountSchema, adminLevelSchema, newAdminSchema, accountsPageSchema, suspendAccountSchema, removeAccountQuerySchema,
  accountDeletionResultSchema,
} from '../schemas/admin/accounts.schema.js';
import {
  commissionSchema, companyCommissionSchema, reconciliationSchema, reconciliationQuerySchema, pageQuerySchema, adminPaymentsQuerySchema,
  settlementSchema, adminPaymentSchema, adminPaymentsPageSchema, pendingRefundsPageSchema, refundSchema, settlementResultSchema,
  refundEnColaSchema,
} from '../schemas/admin/payments.schema.js';
import {
  assignTicketSchema, adminCancelBookingSchema, adminIncidentsQuerySchema, adminReviewsQuerySchema, adminTicketsQuerySchema,
  incidentStatusSchema, adminIncidentSchema, moderateReviewBodySchema, adminIncidentsPageSchema, adminReviewsPageSchema,
  adminTicketsPageSchema, adminReviewSchema, adminCancelledBookingSchema, resolveTicketSchema, adminTicketSchema,
  newAdminTicketBodySchema, ticketChangeBodySchema, newAdminIncidentBodySchema,
} from '../schemas/admin/support.schema.js';
import { adminNoticeBodySchema, adminNoticeSentSchema } from '../schemas/admin/notices.schema.js';
import { adjustmentSchema, adjustmentsPageSchema, adjustmentsQuerySchema, newAdjustmentBodySchema } from '../schemas/admin/adjustments.schema.js';
import {
  addonSchema, adminAddonSchema, categoryChangeSchema, adminCategorySchema, auditLogQuerySchema, reportQuerySchema,
  adminAddonsListSchema, adminCategoriesListSchema, newCategorySchema, auditLogPageSchema, reportSchema,
} from '../schemas/admin/reports.schema.js';
import { notificationsQuerySchema, readAllSchema, notificationsPageSchema } from '../schemas/notifications/notifications.schema.js';
import { adminReasonBodySchema, adminReasonSchema, withAdminReason } from '../schemas/admin/admin-reason.schema.js';
import {
  companyChangeBodySchema, createdCompanySchema, inviteManagerAdminBodySchema, invitedManagerSchema, managerChangeBodySchema, newCompanyBodySchema,
} from '../schemas/admin/companies.schema.js';
import { createdStaffSchema, newStaffAdminBodySchema, staffChangeAdminBodySchema } from '../schemas/admin/staff.schema.js';
import {
  adminPaymentMethodsSchema, createdHouseholdSchema, householdChangeBodySchema, newHouseholdBodySchema,
} from '../schemas/admin/households.schema.js';
import {
  adminSectorsQuerySchema, newSectorBodySchema, publicSectorsQuerySchema, publicSectorsSchema, sectorChangeBodySchema, sectorSchema, sectorsPageSchema,
} from '../schemas/admin/sectors.schema.js';
import { registerDeviceSchema } from '../schemas/notifications/devices.schema.js';
import {
  EVIDENCE_FIELD, EVIDENCE_MAX, assignmentSchema, completeSchema, assignmentsQuerySchema, incidentsQuerySchema, incidentSchema,
  startTripSchema, newIncidentSchema, assignmentsPageSchema, incidentsPageSchema,
} from '../schemas/staff/field-operations.schema.js';
import {
  addressChangeSchema, paymentMethodChangeSchema, preferencesChangeSchema, phoneChangeSchema, tokenizeQuerySchema,
  addressSchema, paymentMethodSchema, newAddressSchema, newPaymentMethodSchema, newPhoneSchema, preferencesSchema,
  phoneSchema, simulatedTokenSchema, listOf, reverseGeocodingQuerySchema, suggestedAddressSchema,
} from '../schemas/household/household.schema.js';
import { closeSessionsSchema, ownCredentialsSchema } from '../schemas/identity/own-account.schema.js';
import {
  profileChangeSchemaWithPhone, consentSchema, ownProfileSchema, erasureRequestSchema, createdTicketSchema,
} from '../schemas/identity/me.schema.js';
import {
  DOCUMENT_FIELDS, completeHouseholdSchema, registeredCompanySchema, createdProfileSchema, companyRegistrationSchema, householdRegistrationSchema,
} from '../schemas/identity/registration.schema.js';
import {
  paymentHistoryPageSchema, paymentHistoryQuerySchema, paymentPageQuerySchema, paymentStatusSchema, startPaymentSchema, receivedNotificationSchema, paymentSessionSchema,
} from '../schemas/payments/payments.schema.js';
import {
  newTicketSchema, newMessageSchema, ticketsQuerySchema, companyTicketsQuerySchema, ticketMessageSchema,
  ticketSchema, ticketsPageSchema,
} from '../schemas/support/tickets.schema.js';

/**
 * Documento OpenAPI 3.1 generado desde los esquemas zod (D-12). `scripts/generate-openapi.ts` lo escribe en
 * `docs/openapi.yaml`; una prueba falla si el archivo no está al día.
 *
 * La lista se declara aquí; una prueba (Q4) exige que coincida exactamente con las rutas de `v1Routes`.
 */
export type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface DocumentedRoute {
  method: Method;
  /** Camino relativo a `/api/v1`, con parámetros en formato OpenAPI (`/hogar/reservas/{id}`). */
  path: string;
  summary: string;
  tag: string;
  public: boolean;
  /** Esquema del cuerpo JSON de la petición, si lleva. Con `files`, es el campo `datos` de un multipart. */
  body?: z.ZodType;
  /** Cabeceras propias de la ruta (además de X-Correlation-Id). */
  headers?: readonly { name: string; required: boolean; description: string }[];
  /**
   * Cuerpo de ejemplo válido para `cuerpo`: sale en OpenAPI y lo usa la batería de seguridad. Una prueba exige que exista y
   * valide. En una subida del administrador (BACKEND-3 G4) son sus campos de texto (`motivo`), para que la batería llegue
   * al caso de uso.
   */
  example?: unknown;
  /** Parámetros de consulta (cada clave del objeto es un parámetro `in: query`). */
  query?: z.ZodObject;
  /** Campos de archivo de un cuerpo multipart/form-data (PDF, JPG o PNG de hasta 5 MB). */
  files?: readonly string[];
  /** Campos de archivo que admiten varios archivos (van como arreglo binario), con su mínimo y su máximo. */
  multiFiles?: Readonly<Record<string, { min: number; max: number }>>;
  /** Campos de texto de un multipart sin `datos`: cada clave del esquema es un campo de texto. */
  texts?: z.ZodObject;
  responses: Record<number, { description: string; schema?: z.ZodType }>;
}

/** Ruta del hogar con sus errores habituales (401, 403 y, con `:id`, 404). */
function householdRoute(method: Method, path: string, summary: string, ok: [number, string, z.ZodType?], extra: Partial<DocumentedRoute> = {}): DocumentedRoute {
  const [code, description, schema] = ok;
  return {
    method, path, summary, tag: 'hogar', public: false, ...extra,
    responses: {
      [code]: { description, ...(schema ? { schema: schema } : {}) },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo hogares', schema: errorSchema },
    },
  };
}

/** Ruta del responsable de empresa con sus errores habituales (401 y 403: otro rol o D-30). */
function companyRoute(method: Method, path: string, summary: string, ok: [number, string, z.ZodType?], extra: Partial<DocumentedRoute> = {}): DocumentedRoute {
  const [code, description, schema] = ok;
  return {
    method, path, summary, tag: 'empresa', public: false, ...extra,
    responses: {
      [code]: { description, ...(schema ? { schema: schema } : {}) },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo responsables; empresa no certificada o suspendida (D-30)', schema: errorSchema },
      ...extra.responses,
    },
  };
}

/** Agrega respuestas de error (con el esquema de error) a una ruta ya armada. */
function withResponses(route: DocumentedRoute, extra: Record<number, string>): DocumentedRoute {
  const responses = { ...route.responses };
  for (const [code, description] of Object.entries(extra)) responses[Number(code)] = { description, schema: errorSchema };
  return { ...route, responses };
}

const addressesList = listOf(addressSchema, 'ListaDirecciones');
const phonesList = listOf(phoneSchema, 'ListaTelefonos');
const methodsList = listOf(paymentMethodSchema, 'ListaMetodosPago');

/** Datos del hogar (CP3.2). */
const HOUSEHOLD_DATA_ROUTES: readonly DocumentedRoute[] = [
  householdRoute('get', '/hogar/direcciones', 'Direcciones del hogar', [200, 'Direcciones', addressesList]),
  householdRoute('post', '/hogar/direcciones', 'Agregar una dirección (la primera es la principal)', [201, 'Dirección creada', addressSchema], { body: newAddressSchema, example: { calle: 'Calle 1 #2', sector: 'Piantini', ciudad: 'Santo Domingo' } }),
  householdRoute('get', '/hogar/direcciones/{id}', 'Una dirección propia', [200, 'Dirección', addressSchema]),
  householdRoute('patch', '/hogar/direcciones/{id}', 'Cambiar una dirección o marcarla principal', [200, 'Dirección', addressSchema], { body: addressChangeSchema, example: { alias: 'Casa' } }),
  householdRoute('delete', '/hogar/direcciones/{id}', 'Borrar una dirección (si era la principal, pasa a serlo la más antigua)', [204, 'Borrada']),
  householdRoute('get', '/hogar/geocodificacion/inversa', 'Calle, sector y ciudad sugeridos para el pin que marca el hogar (20 consultas por hora por cuenta)', [200, 'Dirección sugerida', suggestedAddressSchema], {
    query: reverseGeocodingQuerySchema,
    responses: { 400: { description: 'Punto fuera de República Dominicana o consulta inválida', schema: errorSchema }, 429: { description: 'Más de 20 consultas en una hora', schema: errorSchema } },
  }),
  householdRoute('get', '/hogar/telefonos', 'Teléfonos del hogar', [200, 'Teléfonos', phonesList]),
  householdRoute('post', '/hogar/telefonos', 'Agregar un teléfono (el primero es el principal)', [201, 'Teléfono creado', phoneSchema], { body: newPhoneSchema, example: { numero: '809-555-0101', tipo: 'movil' } }),
  householdRoute('get', '/hogar/telefonos/{id}', 'Un teléfono propio', [200, 'Teléfono', phoneSchema]),
  householdRoute('patch', '/hogar/telefonos/{id}', 'Cambiar un teléfono o marcarlo principal', [200, 'Teléfono', phoneSchema], { body: phoneChangeSchema, example: { numero: '809-555-0102' } }),
  householdRoute('delete', '/hogar/telefonos/{id}', 'Borrar un teléfono', [204, 'Borrado']),
  householdRoute('get', '/hogar/metodos-pago', 'Métodos de pago (sin el token de la pasarela)', [200, 'Métodos', methodsList]),
  householdRoute('post', '/hogar/metodos-pago', 'Agregar un método con el token de la pasarela y los últimos 4 dígitos (RN-08)', [201, 'Método creado', paymentMethodSchema], { body: newPaymentMethodSchema, example: { tipo: 'tarjeta_credito', token: 'tok_sim_000000000000000000000000', ultimosDigitos: '4242', vencimiento: '12/29' } }),
  householdRoute('get', '/hogar/metodos-pago/{id}', 'Un método de pago propio', [200, 'Método', paymentMethodSchema]),
  householdRoute('patch', '/hogar/metodos-pago/{id}', 'Marcar como predeterminado', [200, 'Método', paymentMethodSchema], { body: paymentMethodChangeSchema, example: { predeterminado: true } }),
  householdRoute('delete', '/hogar/metodos-pago/{id}', 'Borrar un método (los pagos conservan el tipo congelado)', [204, 'Borrado']),
  householdRoute('get', '/hogar/preferencias-notificacion', 'Preferencias por tipo de evento (sin fila, activo)', [200, 'Preferencias', preferencesSchema]),
  householdRoute('put', '/hogar/preferencias-notificacion', 'Activar o desactivar tipos de evento', [200, 'Preferencias', preferencesSchema], { body: preferencesChangeSchema, example: { preferencias: [{ tipo: 'pago_procesado', activo: false }] } }),
  {
    method: 'get', path: '/pasarela-simulada/tokenizar', tag: 'pasarela', public: true, query: tokenizeQuerySchema,
    summary: 'Página de tokenización del simulador: solo con el simulador activo y fuera de producción (recibe solo los últimos 4 dígitos)',
    responses: { 200: { description: 'Token', schema: simulatedTokenSchema }, 404: { description: 'Simulador apagado', schema: errorSchema } },
  },
];
/** Reservas del hogar (CP3.3). */
const BOOKING_ROUTES: readonly DocumentedRoute[] = [
  {
    ...householdRoute('post', '/hogar/reservas', 'Agendar: bloquea el cupo y congela precios y dirección (RF-04). Exige la cabecera Idempotency-Key', [201, 'Reserva agendada (o la misma de un reenvío)', bookingSchema], {
      body: newBookingSchema,
      example: { idEmpresa: '00000000-0000-4000-8000-000000000001', idCategoria: '00000000-0000-4000-8000-000000000002', idCupo: '00000000-0000-4000-8000-000000000003', idDireccion: '00000000-0000-4000-8000-000000000004', adicionales: [] },
    }),
    headers: [{ name: 'Idempotency-Key', required: true, description: '8 a 100 caracteres: letras, números, - o _. Un reenvío con la misma clave devuelve el mismo resultado (RN-09)' }],
  },
  householdRoute('get', '/hogar/reservas', 'Reservas del hogar, de la más próxima a la más antigua', [200, 'Página de reservas', bookingsPageSchema], { query: bookingsQuerySchema }),
  householdRoute('get', '/hogar/reservas/{id}', 'Detalle de una reserva propia con su desglose', [200, 'Reserva', bookingSchema]),
];
/** Pagos (CP3.4). */
const startPayment = householdRoute('post', '/hogar/reservas/{id}/pago', 'Iniciar el pago de una reserva (RF-05, D-25). Exige la cabecera Idempotency-Key', [201, 'Sesión de pago creada', paymentSessionSchema], {
  body: startPaymentSchema,
  example: { metodoPagoTipo: 'tarjeta_credito' },
  headers: [{ name: 'Idempotency-Key', required: true, description: '8 a 100 caracteres: letras, números, - o _. Un reenvío con la misma clave devuelve la misma sesión (RN-09)' }],
});
const PAYMENT_ROUTES: readonly DocumentedRoute[] = [
  {
    ...startPayment,
    responses: {
      ...startPayment.responses,
      404: { description: 'Reserva o método de pago no encontrado', schema: errorSchema },
      409: { description: 'La reserva no está pendiente de pago o venció la retención', schema: errorSchema },
      429: { description: 'Máximo de intentos de pago (3 por reserva, 5 por hora)', schema: errorSchema },
    },
  },
  householdRoute('get', '/hogar/reservas/{id}/pago', 'Estado del pago de una reserva', [200, 'Estado del pago', paymentStatusSchema]),
  householdRoute('get', '/hogar/pagos', 'Historial de pagos del hogar, paginado: código de reserva, fecha, estado, montos y método (sin token de la pasarela)', [200, 'Página de pagos', paymentHistoryPageSchema], {
    query: paymentHistoryQuerySchema,
  }),
  {
    method: 'post',
    path: '/pagos/notificacion',
    summary: 'Recibir notificación de pago de la pasarela (RF-05)',
    tag: 'pago',
    public: true,
    responses: {
      200: { description: 'Notificación recibida', schema: receivedNotificationSchema },
      401: { description: 'Firma inválida', schema: errorSchema },
    },
  },
  {
    method: 'get',
    path: '/pasarela-simulada/pagar/{ref}',
    summary: 'Página del simulador: confirmar o rechazar un pago',
    tag: 'pasarela',
    public: true,
    query: paymentPageQuerySchema,
    responses: {
      200: { description: 'Notificación recibida', schema: receivedNotificationSchema },
      404: { description: 'Simulador apagado o referencia inválida', schema: errorSchema },
    },
  },
];
/** Tickets del hogar (CP3.5, RF-13). */
const TICKET_ROUTES: readonly DocumentedRoute[] = [
  householdRoute('post', '/hogar/tickets', 'Abrir un ticket de soporte', [201, 'Ticket creado', ticketSchema], {
    body: newTicketSchema,
    example: { tipo: 'calidad', descripcion: 'La limpieza quedó incompleta' },
  }),
  householdRoute('get', '/hogar/tickets', 'Tickets del hogar con paginación', [200, 'Página de tickets', ticketsPageSchema], { query: ticketsQuerySchema }),
  withResponses(householdRoute('get', '/hogar/tickets/{id}', 'Detalle de un ticket con su hilo', [200, 'Ticket', ticketSchema]), {
    404: 'Ticket no encontrado o de otro hogar',
  }),
  withResponses(householdRoute('post', '/hogar/tickets/{id}/mensajes', 'Agregar un mensaje al ticket', [201, 'Mensaje creado', ticketMessageSchema], {
    body: newMessageSchema,
    example: { contenido: 'Gracias, quedo atento' },
  }), { 404: 'Ticket no encontrado o de otro hogar', 409: 'El ticket está resuelto' }),
];
/** Seguimiento y cancelación del hogar (CP3.5, RF-06, D-28). */
const TRACKING_ROUTES: readonly DocumentedRoute[] = [
  withResponses(householdRoute('get', '/hogar/reservas/{id}/seguimiento', 'Seguimiento: hitos, estado, personal asignado y contacto de la empresa (RF-06)', [200, 'Seguimiento', trackingSchema]), {
    404: 'Reserva no encontrada o de otro hogar',
  }),
  withResponses(householdRoute('get', '/hogar/reservas/{id}/cancelacion', 'Vista previa de la cancelación: porcentaje, retenido y reembolso (§7.4)', [200, 'Vista previa', cancellationViewSchema]), {
    404: 'Reserva no encontrada o de otro hogar',
  }),
  withResponses(householdRoute('post', '/hogar/reservas/{id}/cancelar', 'Cancelar desde agendada, confirmada o en_camino; exige el monto retenido aceptado (D-28)', [200, 'Reserva cancelada', cancellationViewSchema], {
    body: cancelSchema,
    example: { motivo: 'Cambio de planes', montoRetenidoAceptadoCentavos: 0 },
  }), {
    404: 'Reserva no encontrada o de otro hogar',
    409: 'Ya empezó o terminó (abra un ticket), ya está cancelada, o la penalidad cambió (trae la vista previa nueva)',
  }),
];
/** Reseñas del hogar (CP3.6, RF-07). */
const REVIEW_ROUTES: readonly DocumentedRoute[] = [
  withResponses(householdRoute('post', '/hogar/reservas/{id}/resena', 'Reseñar una reserva propia completada (una por reserva, RN-02)', [201, 'Reseña publicada', reviewSchema], {
    body: newReviewSchema,
    example: { calificacion: 5, comentario: 'Muy puntuales y amables', etiquetas: ['puntual', 'amable'] },
  }), { 404: 'Reserva no encontrada o de otro hogar', 409: 'La reserva no está completada o ya fue reseñada' }),
  householdRoute('get', '/hogar/empresas/{id}/resenas', 'Reseñas visibles y reportadas de una empresa certificada, sin datos del autor', [200, 'Página de reseñas', companyReviewsPublicPageSchema], { query: reviewsQuerySchema, responses: { 404: { description: 'Empresa no encontrada o no certificada', schema: errorSchema } } }),
  householdRoute('get', '/hogar/resenas', 'Reseñas escritas por el hogar', [200, 'Página de reseñas', reviewsPageSchema], { query: reviewsQuerySchema }),
];
const list = (schema: z.ZodType, id: string) => z.array(schema).meta({ id });
const nf = (that: string) => ({ 404: { description: `${that} no encontrado o de otra empresa`, schema: errorSchema } });
/** Listas que comparten la empresa y el administrador (G4): un solo esquema por id. */
const zonesList = list(zoneSchema, 'ListaZonas');
const servicesList = list(companyServiceSchema, 'ListaServiciosEmpresa');
const addonsList = list(companyAddonSchema, 'ListaAdicionalesEmpresa');
const managersList = list(managerSchema, 'ListaResponsables');
const staffList = list(staffSchema, 'ListaPersonal');
/** Empresa: perfil, cobertura, servicios y verificación (CP4.1, RF-08, D-30). */
const COMPANY_PROFILE_ROUTES: readonly DocumentedRoute[] = [
  companyRoute('get', '/empresa/perfil', 'Perfil de la empresa (también con la empresa pendiente, D-30)', [200, 'Perfil', companyProfileSchema]),
  companyRoute('patch', '/empresa/perfil', 'Editar el perfil (la razón social y el RNC los cambia un administrador)', [200, 'Perfil', companyProfileSchema], {
    body: companyProfileChangeSchema, example: { nombreComercial: 'Limpieza Total', telefonoContacto: '809-555-0101' },
  }),
  companyRoute('put', '/empresa/perfil/logo', 'Subir el logo (JPG o PNG, sin metadatos)', [200, 'Perfil con el logo nuevo', companyProfileSchema], { files: [LOGO_FIELD] }),
  companyRoute('get', '/empresa/zonas', 'Zonas de cobertura', [200, 'Zonas', zonesList]),
  companyRoute('post', '/empresa/zonas', 'Agregar una zona de cobertura', [201, 'Zona creada', zoneSchema], {
    body: newZoneSchema, example: { zona: 'Naco', provincia: 'Distrito Nacional' },
  }),
  companyRoute('patch', '/empresa/zonas/{id}', 'Editar una zona', [200, 'Zona', zoneSchema], {
    body: zoneChangeSchema, example: { zona: 'Piantini' }, responses: nf('Zona'),
  }),
  companyRoute('delete', '/empresa/zonas/{id}', 'Borrar una zona sin personal', [204, 'Zona borrada'], {
    responses: { ...nf('Zona'), 409: { description: 'La zona tiene personal', schema: errorSchema } },
  }),
  companyRoute('get', '/empresa/servicios', 'Categorías que ofrece la empresa con su precio y duración', [200, 'Servicios', servicesList]),
  companyRoute('put', '/empresa/servicios/{id}', 'Ofrecer una categoría o cambiar su precio y duración (no afecta reservas existentes)', [200, 'Servicio', companyServiceSchema], {
    body: servicePriceSchema, example: { precioCentavos: 250_000, duracionMinutos: 180 }, responses: nf('Categoría'),
  }),
  companyRoute('delete', '/empresa/servicios/{id}', 'Dejar de ofrecer una categoría', [204, 'Servicio retirado'], { responses: nf('Servicio') }),
  companyRoute('get', '/empresa/servicios-adicionales', 'Servicios adicionales que ofrece la empresa', [200, 'Adicionales', addonsList]),
  companyRoute('put', '/empresa/servicios-adicionales/{id}', 'Ofrecer un adicional o cambiar su precio', [200, 'Adicional', companyAddonSchema], {
    body: addonPriceSchema, example: { precioCentavos: 50_000 }, responses: nf('Servicio adicional'),
  }),
  companyRoute('delete', '/empresa/servicios-adicionales/{id}', 'Dejar de ofrecer un adicional', [204, 'Adicional retirado'], { responses: nf('Servicio adicional') }),
  companyRoute('get', '/empresa/verificacion', 'Estado e historial de la verificación (también con la empresa pendiente)', [200, 'Verificación', companyVerificationSchema]),
  companyRoute('post', '/empresa/verificacion/documentos', 'Reenviar los documentos de verificación (pendiente o tras un rechazo)', [201, 'Envío registrado', companyVerificationSchema], {
    files: DOCUMENT_FIELDS, responses: { 409: { description: 'La empresa ya está certificada', schema: errorSchema } },
  }),
];
/** Empresa: equipo (CP4.2, §6.2, D-31). */
const TEAM_ROUTES: readonly DocumentedRoute[] = [
  companyRoute('get', '/empresa/responsables', 'Responsables de la empresa', [200, 'Responsables', managersList]),
  companyRoute('post', '/empresa/responsables', 'Invitar a un responsable (queda invitado; se activa en su primer acceso, D-30)', [201, 'Responsable invitado', managerSchema], {
    body: inviteManagerSchema,
    example: { nombres: 'Luis', apellidos: 'Pérez', correo: 'luis@limpia.do', contrasena: 'Ejemplo2026', versionPolitica: '1.0' },
    responses: { 409: { description: 'No se pudo crear la cuenta con esos datos', schema: errorSchema } },
  }),
  companyRoute('get', '/empresa/personal', 'Personal de la empresa (asignable: verificado, activo y disponible)', [200, 'Personal', staffList]),
  companyRoute('post', '/empresa/personal', 'Crear un personal en una zona de la empresa con categorías, horario y documentos (D-31); queda pendiente de verificación', [201, 'Personal creado', staffDetailSchema], {
    body: newStaffSchema,
    example: {
      nombres: 'Ana', apellidos: 'Gómez', correo: 'ana@limpia.do', contrasena: 'Ejemplo2026', versionPolitica: '1.0',
      idZona: '00000000-0000-4000-8000-000000000001', categorias: ['00000000-0000-4000-8000-000000000002'],
      horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }],
    },
    files: STAFF_DOCUMENT_FIELDS,
    responses: { 400: { description: 'La zona no es de la empresa, horario o documentos inválidos', schema: errorSchema } },
  }),
  companyRoute('get', '/empresa/personal/{id}', 'Detalle del personal: categorías, horario y verificaciones', [200, 'Personal', staffDetailSchema], { responses: nf('Personal') }),
  companyRoute('patch', '/empresa/personal/{id}', 'Editar datos, zona, disponibilidad, categorías y horario', [200, 'Personal', staffDetailSchema], {
    body: staffChangeSchema, example: { estadoDisponibilidad: 'vacaciones' }, responses: nf('Personal'),
  }),
  companyRoute('patch', '/empresa/personal/{id}/credenciales', 'Cambiar el correo o la contraseña del personal (jerarquía §6.2)', [204, 'Credenciales cambiadas'], {
    body: staffCredentialsSchema, example: { contrasena: 'Nueva2026x' }, responses: nf('Personal'),
  }),
  companyRoute('post', '/empresa/personal/{id}/suspender', 'Suspender al personal', [204, 'Suspendido'], { responses: nf('Personal') }),
  companyRoute('post', '/empresa/personal/{id}/reactivar', 'Reactivar al personal', [204, 'Reactivado'], { responses: nf('Personal') }),
  companyRoute('delete', '/empresa/personal/{id}', 'Eliminar al personal (D-22: con historial se anonimiza)', [200, 'Resultado', deletionResultSchema], { responses: nf('Personal') }),
  companyRoute('put', '/empresa/personal/{id}/foto', 'Subir o reemplazar la foto del personal (JPG o PNG de hasta 5 MB; se reduce a 800 px y se borra la anterior)', [200, 'Personal con la foto nueva', staffDetailSchema], {
    files: [STAFF_PHOTO_FIELD], responses: nf('Personal'),
  }),
  companyRoute('post', '/empresa/personal/{id}/documentos', 'Reenviar los documentos del personal mientras no esté verificado (D-31)', [201, 'Envío registrado', staffDetailSchema], {
    files: STAFF_DOCUMENT_FIELDS, responses: { ...nf('Personal'), 409: { description: 'El personal ya está verificado', schema: errorSchema } },
  }),
];
/** Empresa: agenda y cupos (CP4.3, RF-04, RF-08). */
const SCHEDULE_ROUTES: readonly DocumentedRoute[] = [
  companyRoute('get', '/empresa/cupos', 'Cupos de la empresa en un rango (por defecto, los próximos 31 días)', [200, 'Página de cupos', slotsPageSchema], {
    query: companySlotsQuerySchema, responses: { 400: { description: 'Rango inválido (máximo 31 días)', schema: errorSchema } },
  }),
  companyRoute('post', '/empresa/cupos', 'Abrir un cupo futuro (sin repetir una franja exacta)', [201, 'Cupo creado', companySlotSchema], {
    body: newSlotSchema, example: { inicio: '2030-01-07T13:00:00.000Z', fin: '2030-01-07T16:00:00.000Z', capacidad: 2 },
    responses: { 409: { description: 'Ya hay un cupo en esa franja', schema: errorSchema } },
  }),
  companyRoute('patch', '/empresa/cupos/{id}', 'Cambiar la capacidad o el horario de un cupo', [200, 'Cupo', companySlotSchema], {
    body: slotChangeSchema, example: { capacidad: 3 },
    responses: { ...nf('Cupo'), 409: { description: 'Capacidad menor que los ocupados, cupo con reservas, pasado o franja repetida', schema: errorSchema } },
  }),
  companyRoute('delete', '/empresa/cupos/{id}', 'Borrar un cupo sin reservas', [204, 'Cupo borrado'], {
    responses: { ...nf('Cupo'), 409: { description: 'El cupo tiene reservas', schema: errorSchema } },
  }),
  companyRoute('get', '/empresa/agenda', 'Agenda: cupos con capacidad, ocupación, reservas en curso, personal asignado y las que faltan por asignar', [200, 'Agenda', scheduleSchema], {
    query: scheduleQuerySchema, responses: { 400: { description: 'Rango inválido (máximo 31 días)', schema: errorSchema } },
  }),
];
/** Empresa: reservas confirmadas, asignación y cancelación (CP4.4, RF-08, D-29, RS-18). */
const COMPANY_BOOKING_ROUTES: readonly DocumentedRoute[] = [
  companyRoute('get', '/empresa/reservas', 'Reservas de la empresa: agendadas (solo consulta, BE-008), confirmadas y posteriores (sin aceptar ni rechazar)', [200, 'Página de reservas', companyBookingsPageSchema], {
    query: companyBookingsQuerySchema,
  }),
  companyRoute('get', '/empresa/reservas/{id}', 'Detalle con desglose, comisión y neto, y personal sugerido; dirección completa desde confirmada (RS-18)', [200, 'Reserva', companyBookingSchema], {
    responses: nf('Reserva'),
  }),
  companyRoute('post', '/empresa/reservas/{id}/asignar', 'Primera asignación de personal (RN-04 y disponibilidad); seguimiento asignado y outbox personal_asignado', [200, 'Reserva asignada', companyBookingSchema], {
    body: assignSchema, example: { idPersonal: '00000000-0000-4000-8000-000000000001' },
    responses: { ...nf('Reserva'), 409: { description: 'Ya asignada, no confirmada, o personal no verificado, de otra empresa, no disponible u ocupado', schema: errorSchema } },
  }),
  companyRoute('post', '/empresa/reservas/{id}/reasignar', 'Reasignar (D-29): solo tras la confirmación de recepción y mientras siga confirmada', [200, 'Reserva reasignada', companyBookingSchema], {
    body: reassignSchema, example: { idPersonal: '00000000-0000-4000-8000-000000000001', motivo: 'El personal se enfermó' },
    responses: { ...nf('Reserva'), 409: { description: 'Antes de la confirmación de recepción, desde en_camino o personal no asignable', schema: errorSchema } },
  }),
  companyRoute('post', '/empresa/reservas/{id}/cancelar', 'Cancelar por falta de personal (solo confirmada): libera el cupo y reembolsa el 100 %', [200, 'Reserva cancelada', companyBookingSchema], {
    body: cancelCompanySchema, example: { motivo: 'No hay personal disponible' },
    responses: { ...nf('Reserva'), 409: { description: 'La reserva no está confirmada (por ejemplo, ya va en camino)', schema: errorSchema } },
  }),
];
/** Empresa: métricas, pagos, reseñas y tickets (CP4.5). */
const COMPANY_INSIGHTS_ROUTES: readonly DocumentedRoute[] = [
  companyRoute('get', '/empresa/metricas', 'Métricas: servicios por categoría, ingresos brutos y netos, ticket promedio, tendencia de calificación, puntualidad y recompra (JSON o CSV)', [200, 'Métricas (o text/csv con formato=csv)', metricsSchema], {
    query: metricsQuerySchema, responses: { 400: { description: 'Rango inválido (máximo 366 días)', schema: errorSchema } },
  }),
  companyRoute('get', '/empresa/pagos', 'Pagos de las reservas de la empresa, con comisión, neto y estado de liquidación', [200, 'Página de pagos', companyPaymentsPageSchema], {
    query: companyPaymentsQuerySchema,
  }),
  companyRoute('get', '/empresa/resenas', 'Reseñas de las reservas de la empresa', [200, 'Página de reseñas', companyReviewsPageSchema], { query: companyReviewsQuerySchema }),
  companyRoute('post', '/empresa/resenas/{id}/reportar', 'Reportar una reseña: pasa a reportada y sigue contando hasta que un administrador la oculte', [204, 'Reportada'], {
    body: reportReviewBodySchema, example: { motivo: 'Contiene insultos hacia el personal' },
    responses: { ...nf('Reseña'), 409: { description: 'Ya reportada u oculta', schema: errorSchema } },
  }),
  companyRoute('get', '/empresa/tickets', 'Tickets de la empresa: los propios y los de sus reservas (filtros: estado y búsqueda por código o tipo)', [200, 'Página de tickets', ticketsPageSchema], { query: companyTicketsQuerySchema }),
  companyRoute('post', '/empresa/tickets', 'Abrir un ticket propio (reserva opcional de la empresa)', [201, 'Ticket creado', ticketSchema], {
    body: newTicketSchema, example: { tipo: 'cobro_incorrecto', descripcion: 'La liquidación de la semana no cuadra' },
    responses: nf('Reserva'),
  }),
  companyRoute('get', '/empresa/tickets/{id}', 'Detalle de un ticket con su hilo', [200, 'Ticket', ticketSchema], { responses: nf('Ticket') }),
  companyRoute('post', '/empresa/tickets/{id}/mensajes', 'Responder en un ticket', [201, 'Mensaje creado', ticketMessageSchema], {
    body: newMessageSchema, example: { contenido: 'Adjuntamos el detalle en este mensaje' },
    responses: { ...nf('Ticket'), 409: { description: 'El ticket está resuelto', schema: errorSchema } },
  }),
];
/** Ruta del personal con sus errores habituales (401 y 403: otro rol o personal sin verificar). */
function staffRoute(method: Method, path: string, summary: string, ok: [number, string, z.ZodType?], extra: Partial<DocumentedRoute> = {}): DocumentedRoute {
  const [code, description, schema] = ok;
  return {
    method, path, summary, tag: 'personal', public: false, ...extra,
    responses: {
      [code]: { description, ...(schema ? { schema: schema } : {}) },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo personal verificado', schema: errorSchema },
      ...extra.responses,
    },
  };
}

const conflict = (description: string) => ({ 409: { description: description, schema: errorSchema } });
/** BACKEND-3 §3.4: toda escritura del administrador lleva `motivo` (5 a 500 caracteres) y deja bitácora. */
const withReason = { 400: { description: 'Datos inválidos o sin motivo (5 a 500 caracteres)', schema: errorSchema } };
const assignmentNotFound = { 404: { description: 'Asignación no encontrada o de otro personal', schema: errorSchema } };

/** Personal: asignaciones, acciones en campo e incidencias (CP5.1, RF-11, §7.1). Sin aceptar ni rechazar; sin coordenadas. */
const STAFF_ROUTES: readonly DocumentedRoute[] = [
  staffRoute('get', '/personal/asignaciones', 'Asignaciones propias (más próximas primero)', [200, 'Página de asignaciones', assignmentsPageSchema], {
    query: assignmentsQuerySchema,
  }),
  staffRoute('get', '/personal/asignaciones/{id}', 'Detalle de una asignación propia: dirección completa e indicaciones (RS-18)', [200, 'Asignación', assignmentSchema], {
    responses: assignmentNotFound,
  }),
  staffRoute('post', '/personal/asignaciones/{id}/confirmar-recepcion', 'Confirmar la recepción de la asignación (no se acepta ni se rechaza)', [200, 'Recepción confirmada', assignmentSchema], {
    responses: { ...assignmentNotFound, ...conflict('No está confirmada o ya se había confirmado la recepción') },
  }),
  staffRoute('post', '/personal/asignaciones/{id}/iniciar-trayecto', 'Iniciar el trayecto con la ETA: pasa a en_camino (exige la recepción confirmada)', [200, 'En camino', assignmentSchema], {
    body: startTripSchema, example: { etaMinutos: 20 },
    responses: { ...assignmentNotFound, ...conflict('Sin la recepción confirmada o fuera de confirmada') },
  }),
  staffRoute('post', '/personal/asignaciones/{id}/registrar-llegada', 'Registrar la llegada: guarda horaLlegada y deja el hito llegada; la reserva sigue en_camino (DC-5)', [200, 'Llegada registrada', assignmentSchema], {
    responses: { ...assignmentNotFound, ...conflict('El trayecto no está iniciado o la llegada ya estaba registrada') },
  }),
  staffRoute('post', '/personal/asignaciones/{id}/iniciar-limpieza', 'Confirmar el inicio de la limpieza: guarda horaInicio, deja el hito inicio_limpieza y pasa a en_ejecucion (exige la llegada registrada, DC-5)', [200, 'En ejecución', assignmentSchema], {
    responses: { ...assignmentNotFound, ...conflict('El trayecto no está iniciado o la llegada no se ha registrado') },
  }),
  staffRoute('post', '/personal/asignaciones/{id}/completar', 'Completar con 1 a 4 fotos de evidencia (JPG o PNG, sin EXIF) y notas de cierre', [200, 'Completada', assignmentSchema], {
    multiFiles: { [EVIDENCE_FIELD]: { min: 1, max: EVIDENCE_MAX } }, texts: completeSchema,
    responses: { ...assignmentNotFound, ...conflict('El servicio no está en ejecución') },
  }),
  staffRoute('post', '/personal/asignaciones/{id}/incidencias', 'Reportar una incidencia en camino o durante el servicio', [201, 'Incidencia registrada', incidentSchema], {
    body: newIncidentSchema, example: { tipo: 'cliente_ausente', descripcion: 'Nadie abre la puerta' },
    responses: { ...assignmentNotFound, ...conflict('La reserva no está en camino ni en ejecución') },
  }),
  staffRoute('get', '/personal/incidencias', 'Incidencias reportadas por el personal', [200, 'Página de incidencias', incidentsPageSchema], {
    query: incidentsQuerySchema,
  }),
  staffRoute('patch', '/personal/disponibilidad', 'Cambiar la propia disponibilidad (disponible, no_disponible o vacaciones); con una reserva en camino o en ejecución no se puede dejar de estar disponible', [200, 'Personal', staffDetailSchema], {
    body: ownAvailabilitySchema, example: { estadoDisponibilidad: 'no_disponible' }, responses: conflict('Tiene una reserva en camino o en ejecución'),
  }),
];

/** Ruta de administración con sus errores habituales (401; 403 por nivel o sin aal2, D-34). */
function adminRoute(method: Method, path: string, summary: string, levels: string, ok: [number, string, z.ZodType?], extra: Partial<DocumentedRoute> = {}): DocumentedRoute {
  const [code, description, schema] = ok;
  return {
    method, path, summary: `${summary} (${levels}; aal2)`, tag: 'admin', public: false, ...extra,
    responses: {
      [code]: { description, ...(schema ? { schema: schema } : {}) },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Nivel no permitido o sesión sin aal2', schema: errorSchema },
      ...extra.responses,
    },
  };
}

const CERTIFIERS = 'superadmin y operaciones';
/** Lecturas de empresas (`view_companies`): superadmin, operaciones, soporte y finanzas. */
const VIEW_COMPANIES = 'view_companies: los cuatro niveles';
const companyNotFound = { 404: { description: 'Empresa no encontrada', schema: errorSchema } };
const verificationNotFound = { 404: { description: 'Verificación no encontrada', schema: errorSchema } };

/** Administración: certificación de empresas y verificación de personal (CP6.1, RF-12). */
const ADMIN_CERTIFICATION_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/empresas', 'Empresas por estado', VIEW_COMPANIES, [200, 'Página de empresas', adminCompaniesPageSchema], { query: adminCompaniesQuerySchema }),
  adminRoute('get', '/admin/empresas/{id}', 'Empresa con zonas, responsables y envíos de verificación (documentos solo por id y tipo)', VIEW_COMPANIES, [200, 'Empresa', adminCompanySchema], {
    responses: companyNotFound,
  }),
  adminRoute('post', '/admin/empresas/{id}/certificar', 'Certificar: aprueba el envío vigente y activa a los responsables invitados (D-30)', CERTIFIERS, [200, 'Empresa certificada', adminCompanySchema], {
    responses: { ...companyNotFound, ...conflict('No está pendiente o no tiene un envío pendiente') },
  }),
  adminRoute('post', '/admin/empresas/{id}/rechazar', 'Rechazar el envío vigente con observaciones (la empresa sigue pendiente)', CERTIFIERS, [200, 'Envío rechazado', adminCompanySchema], {
    body: observationsSchema, example: { observaciones: 'La póliza está vencida' },
    responses: { ...companyNotFound, ...conflict('No está pendiente o no tiene un envío pendiente') },
  }),
  adminRoute('post', '/admin/empresas/{id}/suspender', 'Suspender una empresa certificada (queda de solo lectura, D-30)', CERTIFIERS, [200, 'Empresa suspendida', adminCompanySchema], {
    body: suspensionReasonSchema, example: { motivo: 'Quejas repetidas sin resolver', politicaReservas: 'mantener' },
    responses: { ...companyNotFound, ...conflict('La empresa no está certificada (company_not_certified) o tiene reservas activas y falta la política: company_has_active_bookings con `detalles.reservas` (código, estado, fecha)') },
  }),
  adminRoute('post', '/admin/empresas/{id}/reactivar', 'Reactivar una empresa suspendida', CERTIFIERS, [200, 'Empresa reactivada', adminCompanySchema], {
    responses: { ...companyNotFound, ...conflict('La empresa no está suspendida') },
  }),
  adminRoute('get', '/admin/verificaciones', 'Envíos de verificación de empresas y personal (los más antiguos primero)', CERTIFIERS, [200, 'Página de verificaciones', verificationsPageSchema], {
    query: verificationsQuerySchema,
  }),
  adminRoute('get', '/admin/verificaciones/personal/{id}', 'Envío de verificación de un personal con sus documentos e historial', CERTIFIERS, [200, 'Verificación', adminStaffVerificationSchema], {
    responses: verificationNotFound,
  }),
  adminRoute('post', '/admin/verificaciones/personal/{id}/aprobar', 'Aprobar: el personal pasa a verificado (RN-04)', CERTIFIERS, [200, 'Verificación aprobada', adminStaffVerificationSchema], {
    responses: { ...verificationNotFound, ...conflict('Ya decidido o hay un envío más reciente') },
  }),
  adminRoute('post', '/admin/verificaciones/personal/{id}/rechazar', 'Rechazar con observaciones: el personal pasa a rechazado y puede reenviar (D-31)', CERTIFIERS, [200, 'Verificación rechazada', adminStaffVerificationSchema], {
    body: observationsSchema, example: { observaciones: 'La cédula no es legible' },
    responses: { ...verificationNotFound, ...conflict('Ya decidido o hay un envío más reciente') },
  }),
  adminRoute('get', '/admin/documentos/{tipo}/{id}/url', 'URL firmada de 5 minutos de un documento (tipo empresa o personal); cada lectura queda en la bitácora (RS-15/16)', CERTIFIERS, [200, 'URL firmada', documentUrlSchema], {
    responses: { 404: { description: 'Documento no encontrado', schema: errorSchema } },
  }),
];

const accountNotFound = { 404: { description: 'Cuenta no encontrada (rol o id)', schema: errorSchema } };
const hierarchy = (description: string) => ({ 403: { description: description, schema: errorSchema } });

/** Administración: cuentas y administradores (CP6.2, §6.2). */
const ADMIN_ACCOUNT_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/cuentas', 'Cuentas de los cuatro roles, con filtro por rol, estado y texto', 'superadmin, operaciones y soporte', [200, 'Página de cuentas', accountsPageSchema], {
    query: accountsQuerySchema,
  }),
  adminRoute('get', '/admin/cuentas/{rol}/{id}', 'Una cuenta con sus tickets (incluidas las disputas de cobro), incidencias y reservas', 'superadmin, operaciones y soporte', [200, 'Cuenta', accountSchema], {
    responses: accountNotFound,
  }),
  adminRoute('post', '/admin/cuentas/{rol}/{id}/suspender', 'Suspender (ban en Auth y estado en la base; jerarquía de §6.2)', 'superadmin y operaciones', [200, 'Cuenta suspendida', accountSchema], {
    body: suspendAccountSchema, example: { forzar: false },
    responses: { ...accountNotFound, ...hierarchy('Nivel no permitido, sin aal2 o fuera de la jerarquía'), ...conflict('Último responsable activo de la empresa (last_manager) o personal con reservas vivas (staff_has_assignments, con `detalles.reservas`)') },
  }),
  adminRoute('post', '/admin/cuentas/{rol}/{id}/reactivar', 'Reactivar una cuenta suspendida', 'superadmin y operaciones', [200, 'Cuenta reactivada', accountSchema], {
    responses: { ...accountNotFound, ...hierarchy('Nivel no permitido, sin aal2 o fuera de la jerarquía') },
  }),
  adminRoute('patch', '/admin/cuentas/{rol}/{id}/credenciales', 'Cambiar el correo o la contraseña de otra cuenta (jerarquía de §6.2)', 'superadmin y operaciones', [204, 'Credenciales cambiadas'], {
    body: accountCredentialsSchema, example: { contrasena: 'NuevaClave2026' },
    responses: { ...accountNotFound, ...hierarchy('Nivel no permitido, sin aal2 o fuera de la jerarquía'), ...conflict('El correo no se pudo cambiar') },
  }),
  adminRoute('delete', '/admin/cuentas/{rol}/{id}', 'Eliminar (D-22: con historial se anonimiza; la credencial siempre se borra)', 'superadmin y operaciones', [200, 'Resultado', accountDeletionResultSchema], {
    query: removeAccountQuerySchema,
    responses: { ...accountNotFound, ...hierarchy('Nivel no permitido, sin aal2 o fuera de la jerarquía'), ...conflict('Último responsable activo de la empresa (last_manager) o personal con reservas vivas (staff_has_assignments, con `detalles.reservas`)') },
  }),
  adminRoute('post', '/admin/administradores', 'Crear un administrador de operaciones, soporte o finanzas (nunca superadmin)', 'solo superadmin', [201, 'Administrador creado', accountSchema], {
    body: newAdminSchema,
    example: { nombres: 'Luis', apellidos: 'Mena', correo: 'luis@poppins.do', contrasena: 'Ejemplo2026', nivel: 'soporte', versionPolitica: '1.0' },
    responses: conflict('No se pudo crear la cuenta con esos datos'),
  }),
  adminRoute('patch', '/admin/administradores/{id}/nivel', 'Cambiar el nivel de un administrador; un superadmin solo se degrada a sí mismo y nunca si es el último', 'solo superadmin', [200, 'Administrador', accountSchema], {
    body: adminLevelSchema, example: { nivel: 'finanzas' },
    responses: { ...accountNotFound, ...conflict('Es el último superadmin') },
  }),
];

const ALL = 'todos los niveles';
const FINANCE = 'superadmin y finanzas';
/** BACKEND-3 G8: `finance_adjustments`. */
const ADJUSTMENTS = 'superadmin y finanzas';
const paymentNotFound = { 404: { description: 'Pago no encontrado', schema: errorSchema } };

/** Administración: pagos, reembolsos, liquidaciones, conciliación y comisión (CP6.3, RN-17). */
const ADMIN_PAYMENT_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/pagos', 'Pagos por estado y fecha de creación', ALL, [200, 'Página de pagos', adminPaymentsPageSchema], { query: adminPaymentsQuerySchema }),
  adminRoute('get', '/admin/pagos/conciliacion', 'Conciliación de un día: cada pago cobrado contra lo que responde la pasarela', FINANCE, [200, 'Conciliación', reconciliationSchema], {
    query: reconciliationQuerySchema, responses: { 503: { description: 'La pasarela no responde', schema: errorSchema } },
  }),
  adminRoute('get', '/admin/pagos/{id}', 'Un pago con sus intentos (sin tokens)', ALL, [200, 'Pago', adminPaymentSchema], { responses: paymentNotFound }),
  adminRoute('post', '/admin/pagos/{id}/reembolsar', 'Reembolso parcial o total contra la pasarela; comisión y neto se recalculan sobre lo retenido (§7.4); el acumulado nunca supera lo cobrado y el pago no se borra', FINANCE, [200, 'Pago reembolsado', adminPaymentSchema], {
    body: refundSchema, example: { montoCentavos: 50_000, motivo: 'Servicio incompleto' },
    responses: {
      ...paymentNotFound, ...conflict('Excede lo cobrado, el pago no está aprobado, ya está liquidado o la pasarela lo rechazó'),
      503: { description: 'La pasarela no responde', schema: errorSchema },
    },
  }),
  adminRoute('get', '/admin/reembolsos/pendientes', 'Reembolsos que el worker aún no pudo procesar ante la pasarela', FINANCE, [200, 'Página de reembolsos pendientes', pendingRefundsPageSchema], {
    query: pageQuerySchema,
  }),
  adminRoute('post', '/admin/liquidaciones', 'Liquidar pagos aprobados de reservas completadas (todos o ninguno). Incluye los ajustes pendientes (sin anular) de las empresas de esos pagos y de las de idsEmpresa, y devuelve, por empresa, el neto de los pagos, los cargos, los abonos y el total. El total puede ser negativo: se devuelve tal cual, la liquidación sigue y el saldo se cobra fuera del sistema', FINANCE, [200, 'Pagos liquidados', settlementResultSchema], {
    body: settlementSchema, example: { idsPago: ['00000000-0000-4000-8000-000000000001'], idsEmpresa: ['00000000-0000-4000-8000-000000000002'] },
    responses: {
      400: { description: 'Sin idsPago ni idsEmpresa, o datos inválidos', schema: errorSchema },
      404: { description: 'Una empresa de idsEmpresa no existe (company_not_found)', schema: errorSchema },
      ...conflict('Algún pago no es liquidable (lista en detalles)'),
    },
  }),
  adminRoute('post', '/admin/reembolsos/{id}/reintentar', 'Reintentar un reembolso agotado; lo vuelve a encolar con estado en_cola. El eventId es el id del evento en la outbox (el mismo que devuelve GET /admin/reembolsos/pendientes). Superadmin y finanzas; aal2', FINANCE, [202, 'Reembolso reintentado', refundEnColaSchema], {
    body: adminReasonBodySchema, example: { motivo: 'Error temporal de la pasarela al procesar el reembolso' },
    responses: {
      400: { description: 'Datos inválidos o sin motivo (5 a 500 caracteres)', schema: errorSchema },
      404: { description: 'Reembolso pendiente no encontrado (refund_not_found)', schema: errorSchema },
      409: { description: 'El reembolso no está agotado: ya está en cola o se procesó (refund_not_exhausted)', schema: errorSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Nivel no permitido o sesión sin aal2', schema: errorSchema },
    },
  }),
  adminRoute('patch', '/admin/empresas/{id}/comision', 'Comisión propia de la empresa (porcentaje) o null para la general (D-26)', FINANCE, [200, 'Comisión', companyCommissionSchema], {
    body: commissionSchema, example: { tasaComision: 12.5 }, responses: companyNotFound,
  }),
  adminRoute('get', '/admin/ajustes', 'Ajustes de dinero (cargos y abonos a empresas), más recientes primero', ADJUSTMENTS, [200, 'Página de ajustes', adjustmentsPageSchema], {
    query: adjustmentsQuerySchema,
  }),
  adminRoute('post', '/admin/ajustes', 'Crear un cargo (descuenta del neto de la empresa) o un abono (lo suma); entra en la siguiente liquidación de la empresa. El motivo queda en el ajuste y en la bitácora', ADJUSTMENTS, [201, 'Ajuste creado', adjustmentSchema], {
    body: newAdjustmentBodySchema, example: { idEmpresa: '00000000-0000-4000-8000-000000000001', idReserva: '00000000-0000-4000-8000-000000000002', tipo: 'cargo', montoCentavos: 50_000, motivo: 'Daño reportado por el hogar en la reserva' },
    responses: {
      400: { description: 'Datos inválidos, sin motivo o reserva de otra empresa (booking_company_mismatch)', schema: errorSchema },
      404: { description: 'Empresa o reserva no encontradas (company_not_found, booking_not_found)', schema: errorSchema },
    },
  }),
  adminRoute('post', '/admin/ajustes/{id}/anular', 'Anular un ajuste no liquidado; uno liquidado se corrige con otro ajuste', ADJUSTMENTS, [200, 'Ajuste anulado', adjustmentSchema], {
    body: adminReasonBodySchema, example: { motivo: 'Se creó por error' },
    responses: {
      ...withReason, 404: { description: 'Ajuste no encontrado', schema: errorSchema },
      ...conflict('Ya liquidado (adjustment_settled) o ya anulado (adjustment_voided)'),
    },
  }),
];

const bookingAdminNotFound = { 404: { description: 'Reserva no encontrada', schema: errorSchema } };

const BOOKINGS_WRITE = 'superadmin y operaciones';
const EXAMPLE_ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

/**
 * Administración: reservas. Consulta (CO-4, 1.4.5.4) y gestión (BACKEND-3 G6): crear a nombre del hogar (D-2), asignar,
 * reasignar, reprogramar (D-3), resolver la revisión, editar y cancelar, con `motivo` y bitácora en la misma transacción.
 */
const ADMIN_BOOKING_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/reservas', 'Reservas por estado, empresa, fechas o código, paginadas', ALL, [200, 'Página de reservas', adminBookingsPageSchema], { query: adminBookingsQuerySchema }),
  adminRoute('post', '/admin/reservas', 'Agendar a nombre de un hogar (D-2) con el caso de uso del hogar (retención de 25 minutos, precios congelados, creado_por_administrador) y abrir el cobro con un método que el hogar ya guardó; exige el ticket de su solicitud y la cabecera Idempotency-Key. La reserva se confirma con la notificación firmada de la pasarela, como la del hogar', BOOKINGS_WRITE, [201, 'Reserva agendada con su sesión de cobro', createdAdminBookingSchema], {
    body: newAdminBookingBodySchema,
    headers: [{ name: 'Idempotency-Key', required: true, description: '8 a 100 caracteres: letras, números, - o _. Un reenvío con la misma clave devuelve la misma reserva y la misma sesión (RN-09)' }],
    example: {
      idUsuario: EXAMPLE_ID(1), idDireccion: EXAMPLE_ID(2), idCupo: EXAMPLE_ID(3), idCategoria: EXAMPLE_ID(4), adicionales: [],
      idMetodoPago: EXAMPLE_ID(5), idTicket: EXAMPLE_ID(6), motivo: 'El cliente pidió la reserva por teléfono',
    },
    responses: {
      ...withReason, 404: { description: 'Hogar, dirección, método de pago o ticket no encontrados (household_not_found, payment_method_not_found, ticket_not_found)', schema: errorSchema },
      ...conflict('Hogar inactivo, ticket de otro hogar (ticket_not_related), sin métodos guardados (no_saved_payment_method), cupo sin lugar u oferta no disponible'),
    },
  }),
  adminRoute('get', '/admin/reservas/{id}', 'Detalle: precios, pago e intentos (sin tokens), personal, hitos, incidencias y tickets. La calle y la ciudad solo para superadmin, operaciones y soporte; cada consulta queda en la bitácora', ALL, [200, 'Reserva', adminBookingSchema], {
    responses: bookingAdminNotFound,
  }),
  adminRoute('patch', '/admin/reservas/{id}', 'Editar las instrucciones del servicio (las notas del hogar) mientras la reserva no esté completada ni cancelada; los precios congelados no se editan (§3.5)', BOOKINGS_WRITE, [200, 'Reserva', adminBookingSchema], {
    body: bookingChangeAdminBodySchema, example: { instrucciones: 'Tocar el timbre del apartamento 3B', motivo: 'El cliente llamó para agregar la indicación' },
    responses: { ...withReason, ...bookingAdminNotFound, ...conflict('La reserva ya está cerrada (booking_closed)') },
  }),
  adminRoute('get', '/admin/reservas/{id}/personal-sugerido', 'Personal sugerido para asignar (las mismas reglas que ve la empresa); vacío si la reserva no está confirmada', ALL, [200, 'Personal sugerido', suggestedStaffAdminSchema], {
    responses: bookingAdminNotFound,
  }),
  adminRoute('post', '/admin/reservas/{id}/asignar', 'Asignar personal a nombre de la empresa, con sus validaciones (verificado, activo, disponible y libre en ese horario)', BOOKINGS_WRITE, [200, 'Reserva', adminBookingSchema], {
    body: assignStaffAdminBodySchema, example: { idPersonal: EXAMPLE_ID(1), motivo: 'La empresa pidió ayuda para asignar' },
    responses: { ...withReason, ...bookingAdminNotFound, ...conflict('No asignable: no confirmada, ya asignada o personal no compatible') },
  }),
  adminRoute('post', '/admin/reservas/{id}/reasignar', 'Reasignar a otro personal de la empresa mientras la reserva siga confirmada (DEC-03), con las mismas validaciones', BOOKINGS_WRITE, [200, 'Reserva', adminBookingSchema], {
    body: assignStaffAdminBodySchema, example: { idPersonal: EXAMPLE_ID(1), motivo: 'El personal asignado se enfermó' },
    responses: { ...withReason, ...bookingAdminNotFound, ...conflict('No reasignable: no confirmada, sin personal, el mismo personal o no compatible') },
  }),
  adminRoute('post', '/admin/reservas/{id}/reprogramar', 'Reprogramar (D-3) a otro cupo de la misma empresa con lugar, solo agendada o confirmada y con el ticket de la solicitud del hogar o de la empresa; el precio no cambia. Si el personal no puede en el horario nuevo se le quita la asignación (personalRetirado) y la reserva sigue confirmada para que la empresa asigne. Avisa al hogar, a la empresa y al personal', BOOKINGS_WRITE, [200, 'Reserva reprogramada', rescheduledAdminBookingSchema], {
    body: rescheduleAdminBodySchema, example: { idCupo: EXAMPLE_ID(1), idTicket: EXAMPLE_ID(2), motivo: 'El cliente pidió cambiar el día' },
    responses: {
      ...withReason, 404: { description: 'Reserva o ticket no encontrados', schema: errorSchema },
      ...conflict('Estado no reprogramable, ticket ajeno a la reserva (ticket_not_related), el mismo cupo o cupo sin lugar'),
    },
  }),
  adminRoute('post', '/admin/reservas/{id}/resolver-revision', 'Resolver una reserva marcada para revisión: completar con la hora de fin real, o cancelar con un reembolso total o parcial (lo demás queda retenido para la empresa). Quita la marca', BOOKINGS_WRITE, [200, 'Reserva resuelta', resolvedReviewAdminSchema], {
    body: resolveReviewAdminBodySchema, example: { accion: 'completar', horaFinReal: '2026-01-01T12:00:00.000Z', motivo: 'El personal confirmó por teléfono que terminó' },
    responses: { ...withReason, ...bookingAdminNotFound, ...conflict('La reserva no está marcada para revisión (booking_not_in_review) o ya está cerrada') },
  }),
  adminRoute('post', '/admin/reservas/{id}/cancelar', 'Cancelar por intervención desde confirmada o en camino: libera el cupo y reembolsa el 100 % (§7.4)', BOOKINGS_WRITE, [200, 'Reserva cancelada', adminCancelledBookingSchema], {
    body: adminCancelBookingSchema, example: { motivo: 'La empresa no se presentó' },
    responses: { ...withReason, ...bookingAdminNotFound, ...conflict('En ejecución, completada o cancelada: la vía es el ticket') },
  }),
];

/** Administración: parámetros generales (CO-5, 1.4.5.3). */
const ADMIN_SETTINGS_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/configuracion', 'Parámetros generales: comisión por defecto, ITBIS, penalidades, tolerancia de puntualidad y SLA de tickets', ALL, [200, 'Parámetros', settingsSchema]),
  adminRoute('patch', '/admin/configuracion', 'Cambiar parámetros (sesión sensible). Aplica solo a operaciones nuevas: lo ya congelado en reservas y pagos no cambia. Cada cambio queda en la bitácora', 'superadmin', [200, 'Parámetros', settingsSchema], {
    body: settingsChangeSchema, example: { itbis: 16, slaHoras: { alta: 24, baja: null } },
  }),
];

const SUPPORT = 'superadmin, operaciones y soporte';
const ticketNotFound = { 404: { description: 'Ticket no encontrado', schema: errorSchema } };

/** Administración: soporte, disputas, moderación e incidencias (CP6.4, RF-13). */
const ADMIN_SUPPORT_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/tickets', 'Tickets por estado, prioridad y SLA (vencido o por vencer en 4 horas)', SUPPORT, [200, 'Página de tickets', adminTicketsPageSchema], {
    query: adminTicketsQuerySchema,
  }),
  adminRoute('post', '/admin/tickets', 'Abrir un ticket a nombre de un hogar (idUsuario) o de un responsable (idResponsable), con la prioridad que elige el administrador; el SLA sale de sus horas. El asunto abre el primer mensaje. Avisa a soporte (ticket_abierto)', SUPPORT, [201, 'Ticket abierto', adminTicketSchema], {
    body: newAdminTicketBodySchema,
    example: { idUsuario: EXAMPLE_ID(1), tipo: 'cobro_incorrecto', prioridad: 'alta', asunto: 'Cobro doble', mensaje: 'El hogar llamó: le cobraron dos veces la reserva', motivo: 'El hogar no puede entrar a la app' },
    responses: { ...withReason, 404: { description: 'Hogar, responsable o reserva no encontrados', schema: errorSchema } },
  }),
  adminRoute('post', '/admin/tickets/{id}/reabrir', 'Reabrir un ticket resuelto: vuelve a abierto (o en_proceso si tiene administrador asignado) y se borra la resolución; el SLA no cambia', SUPPORT, [200, 'Ticket reabierto', adminTicketSchema], {
    body: adminReasonBodySchema, example: { motivo: 'El hogar dice que el problema sigue' },
    responses: { ...withReason, ...ticketNotFound, ...conflict('El ticket no está resuelto (ticket_not_resolved)') },
  }),
  adminRoute('patch', '/admin/tickets/{id}', 'Cambiar tipo y prioridad; recalcula el vencimiento del SLA desde la creación con las horas de la prioridad', SUPPORT, [200, 'Ticket', adminTicketSchema], {
    body: ticketChangeBodySchema, example: { prioridad: 'alta', motivo: 'El cobro afecta a varias reservas' },
    responses: { ...withReason, ...ticketNotFound, ...conflict('El ticket ya está resuelto') },
  }),
  adminRoute('get', '/admin/tickets/{id}', 'Un ticket con su hilo', SUPPORT, [200, 'Ticket', adminTicketSchema], { responses: ticketNotFound }),
  adminRoute('post', '/admin/tickets/{id}/asignar', 'Asignar el ticket (a quien llama si no se indica otro administrador): pasa a en_proceso', SUPPORT, [200, 'Ticket', adminTicketSchema], {
    body: assignTicketSchema, example: {}, responses: { ...ticketNotFound, ...conflict('El ticket está resuelto') },
  }),
  adminRoute('post', '/admin/tickets/{id}/mensajes', 'Responder: pasa a respondido y avisa a quien lo abrió (ticket_respondido)', SUPPORT, [201, 'Mensaje creado', ticketMessageSchema], {
    body: newMessageSchema, example: { contenido: 'Ya revisamos el cobro y procesamos el ajuste' },
    responses: { ...ticketNotFound, ...conflict('El ticket está resuelto') },
  }),
  adminRoute('post', '/admin/tickets/{id}/resolver', 'Resolver con la resolución: pasa a resuelto con fecha', SUPPORT, [200, 'Ticket resuelto', adminTicketSchema], {
    body: resolveTicketSchema, example: { resolucion: 'Se reembolsó la diferencia' },
    responses: { ...ticketNotFound, ...conflict('El ticket ya está resuelto') },
  }),
  adminRoute('get', '/admin/resenas', 'Reseñas por estado de moderación (por ejemplo, las reportadas)', SUPPORT, [200, 'Página de reseñas', adminReviewsPageSchema], {
    query: adminReviewsQuerySchema,
  }),
  adminRoute('post', '/admin/resenas/{id}/moderar', 'Moderar: oculta sale de la reputación y del perfil público; visible vuelve (M-004)', SUPPORT, [200, 'Reseña', adminReviewSchema], {
    body: moderateReviewBodySchema, example: { estado: 'oculta', motivo: 'Lenguaje ofensivo hacia el personal' },
    responses: { ...withReason, 404: { description: 'Reseña no encontrada', schema: errorSchema } },
  }),
  adminRoute('get', '/admin/incidencias', 'Incidencias del personal por estado', SUPPORT, [200, 'Página de incidencias', adminIncidentsPageSchema], {
    query: adminIncidentsQuerySchema,
  }),
  adminRoute('post', '/admin/incidencias', 'Registrar una incidencia a nombre del personal asignado a la reserva, con sus mismas reglas (en camino o durante el servicio). Avisa a la empresa, a operaciones y a soporte', SUPPORT, [201, 'Incidencia registrada', adminIncidentSchema], {
    body: newAdminIncidentBodySchema, example: { idReserva: EXAMPLE_ID(1), tipo: 'acceso_denegado', descripcion: 'Nadie abre la puerta del edificio', motivo: 'El personal llamó porque no tiene datos' },
    responses: {
      ...withReason, 404: { description: 'Reserva no encontrada', schema: errorSchema },
      ...conflict('La reserva no tiene personal (staff_not_assigned) o no está en camino ni en ejecución (incident_not_allowed)'),
    },
  }),
  adminRoute('post', '/admin/notificaciones', 'Aviso manual (aviso_administrador) a un hogar, responsable o personal, a los responsables activos de una empresa o a todas las cuentas activas de un rol. Se entrega por la outbox: bandeja y, si hay dispositivo, push', SUPPORT, [202, 'Aviso en cola', adminNoticeSentSchema], {
    body: adminNoticeBodySchema,
    example: { titulo: 'Mantenimiento', mensaje: 'La app estará en mantenimiento el domingo de 2 a 4 a. m.', destino: 'rol', rol: 'hogar', motivo: 'Aviso del mantenimiento programado' },
    responses: { ...withReason, 404: { description: 'Cuenta o empresa no encontrada', schema: errorSchema } },
  }),
  adminRoute('patch', '/admin/incidencias/{id}', 'Cambiar el estado de una incidencia (resuelta fija la fecha de resolución)', SUPPORT, [200, 'Incidencia', adminIncidentSchema], {
    body: incidentStatusSchema, example: { estado: 'en_revision' }, responses: { 404: { description: 'Incidencia no encontrada', schema: errorSchema } },
  }),
];

const CATALOG = 'superadmin y operaciones';
const categoryNotFound = { 404: { description: 'Categoría no encontrada', schema: errorSchema } };
const addonNotFound = { 404: { description: 'Servicio adicional no encontrado', schema: errorSchema } };

/** Administración: reportes, catálogo y bitácora (CP6.5). */
const ADMIN_REPORT_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/reportes/{tipo}', 'Reporte de ingresos (por categoría y método), reservas por estado, calificaciones por mes o empresas por estado; JSON o CSV', ALL, [200, 'Reporte (o text/csv con formato=csv)', reportSchema], {
    query: reportQuerySchema,
    responses: { 400: { description: 'Rango inválido (máximo 366 días)', schema: errorSchema }, 404: { description: 'Tipo de reporte desconocido', schema: errorSchema } },
  }),
  adminRoute('get', '/admin/categorias', 'Categorías de servicio', CATALOG, [200, 'Categorías', adminCategoriesListSchema]),
  adminRoute('post', '/admin/categorias', 'Crear una categoría', CATALOG, [201, 'Categoría creada', adminCategorySchema], {
    body: newCategorySchema, example: { nombre: 'Limpieza profunda', codigo: 'profunda', duracionReferencialMinutos: 240 }, responses: conflict('Nombre o código repetido'),
  }),
  adminRoute('get', '/admin/categorias/{id}', 'Una categoría', CATALOG, [200, 'Categoría', adminCategorySchema], { responses: categoryNotFound }),
  adminRoute('patch', '/admin/categorias/{id}', 'Editar una categoría', CATALOG, [200, 'Categoría', adminCategorySchema], {
    body: categoryChangeSchema, example: { descripcion: 'Incluye cocina y baños', activa: true }, responses: { ...categoryNotFound, ...conflict('Nombre repetido') },
  }),
  adminRoute('delete', '/admin/categorias/{id}', 'Borrar una categoría que nadie usa (ni empresas, ni reservas, ni personal)', CATALOG, [204, 'Categoría borrada'], {
    responses: { ...categoryNotFound, ...conflict('La categoría está en uso') },
  }),
  adminRoute('get', '/admin/servicios-adicionales', 'Servicios adicionales', CATALOG, [200, 'Adicionales', adminAddonsListSchema]),
  adminRoute('post', '/admin/servicios-adicionales', 'Crear un servicio adicional', CATALOG, [201, 'Adicional creado', adminAddonSchema], {
    body: addonSchema, example: { nombre: 'Limpieza de nevera' }, responses: conflict('Nombre repetido'),
  }),
  adminRoute('get', '/admin/servicios-adicionales/{id}', 'Un servicio adicional', CATALOG, [200, 'Adicional', adminAddonSchema], { responses: addonNotFound }),
  adminRoute('patch', '/admin/servicios-adicionales/{id}', 'Renombrar un servicio adicional', CATALOG, [200, 'Adicional', adminAddonSchema], {
    body: addonSchema, example: { nombre: 'Limpieza de horno' }, responses: { ...addonNotFound, ...conflict('Nombre repetido') },
  }),
  adminRoute('delete', '/admin/servicios-adicionales/{id}', 'Borrar un servicio adicional que nadie ofrece ni reservó', CATALOG, [204, 'Adicional borrado'], {
    responses: { ...addonNotFound, ...conflict('El servicio adicional está en uso') },
  }),
  adminRoute('get', '/admin/bitacora', 'Bitácora de acciones de administradores, paginada', 'solo superadmin', [200, 'Página de la bitácora', auditLogPageSchema], {
    query: auditLogQuerySchema,
  }),
];

const sectorNotFound = { 404: { description: 'Sector no encontrado', schema: errorSchema } };

/** Administración: catálogo de sectores (BACKEND-3 G2, DEC-08). */
const ADMIN_SECTOR_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/sectores', 'Sectores, activos y desactivados, con filtros y paginado', CATALOG, [200, 'Página de sectores', sectorsPageSchema], { query: adminSectorsQuerySchema }),
  adminRoute('get', '/admin/sectores/{id}', 'Un sector', CATALOG, [200, 'Sector', sectorSchema], { responses: sectorNotFound }),
  adminRoute('post', '/admin/sectores', 'Crear un sector (con motivo; queda en la bitácora)', CATALOG, [201, 'Sector creado', sectorSchema], {
    body: newSectorBodySchema, example: { nombre: 'Naco', provincia: 'Distrito Nacional', motivo: 'Lo piden las empresas de la zona' },
    responses: { ...withReason, ...conflict('Ya existe un sector con ese nombre en esa provincia (sector_name_taken)') },
  }),
  adminRoute('patch', '/admin/sectores/{id}', 'Editar, activar o desactivar un sector (con motivo; un sector desactivado sale de la lista pública)', CATALOG, [200, 'Sector', sectorSchema], {
    body: sectorChangeBodySchema, example: { activo: false, motivo: 'Sector duplicado: se usa Naco' },
    responses: { ...withReason, ...sectorNotFound, ...conflict('Nombre repetido en la provincia (sector_name_taken)') },
  }),
  adminRoute('delete', '/admin/sectores/{id}', 'Borrar un sector que no usa ninguna zona ni dirección (con motivo); en uso: 409 has_history, se desactiva', CATALOG, [204, 'Sector borrado'], {
    body: adminReasonBodySchema, example: { motivo: 'Creado por error' },
    responses: { ...withReason, ...sectorNotFound, ...conflict('El sector está en uso: desactívelo (has_history)') },
  }),
];

const householdNotFound = { 404: { description: 'Hogar no encontrado (account_not_found) o dato ajeno al hogar', schema: errorSchema } };
const HOUSEHOLDS = 'superadmin y operaciones';
const VIEW_ACCOUNTS = 'superadmin, operaciones y soporte';

const COMPANIES_WRITE = 'superadmin y operaciones';
const adminCompanyNotFound = { 404: { description: 'Empresa no encontrada (company_not_found) o dato ajeno a la empresa', schema: errorSchema } };
const motivoText = z.object({ motivo: adminReasonSchema });

/**
 * Administración: empresas y responsables (BACKEND-3 G4, D-1, DEC-11). Zonas, servicios, adicionales, cupos y
 * responsables usan los cuerpos y las reglas de la empresa más `motivo`; cada escritura deja la bitácora con el valor
 * anterior, el nuevo y el motivo (razón social y RNC en una fila propia, resaltados).
 */
const ADMIN_COMPANY_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('post', '/admin/empresas', 'Alta asistida de una empresa pendiente con su responsable principal sin contraseña (D-1); los documentos se suben después', COMPANIES_WRITE, [201, 'Empresa creada', createdCompanySchema], {
    body: newCompanyBodySchema,
    example: {
      razonSocial: 'Limpieza Total SRL', nombreComercial: 'Limpieza Total', rnc: '101234567', correoEmpresarial: 'contacto@limpiezatotal.do',
      telefonoContacto: '809-555-0110', direccionFiscal: 'Av. Abraham Lincoln 100, Santo Domingo', idSectores: ['00000000-0000-4000-8000-000000000001'],
      responsable: { nombres: 'Luis', apellidos: 'Pérez', correo: 'luis@limpiezatotal.do', versionPolitica: '1.0' }, motivo: 'Alta pedida por la empresa en la oficina',
    },
    responses: { ...withReason, 404: { description: 'Sector no encontrado o inactivo', schema: errorSchema }, ...conflict('RNC o correo empresarial ya registrados (duplicate_company), o correo del responsable en uso (account_not_created)') },
  }),
  adminRoute('patch', '/admin/empresas/{id}', 'Cambiar todos los datos de la empresa, también razón social, RNC, correo empresarial y dirección fiscal; la cuenta bancaria se escribe completa y se guarda cifrada', COMPANIES_WRITE, [200, 'Perfil', companyProfileSchema], {
    body: companyChangeBodySchema, example: { rnc: '101234568', motivo: 'Corrección del RNC según la constancia de la DGII' },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('RNC o correo empresarial de otra empresa (duplicate_company)') },
  }),
  adminRoute('put', '/admin/empresas/{id}/logo', 'Subir el logo a nombre de la empresa (JPG o PNG, sin metadatos)', COMPANIES_WRITE, [200, 'Perfil con el logo nuevo', companyProfileSchema], {
    files: [LOGO_FIELD], texts: motivoText, example: { motivo: 'Logo enviado por la empresa' }, responses: { ...withReason, ...adminCompanyNotFound },
  }),
  adminRoute('post', '/admin/empresas/{id}/verificacion/documentos', 'Subir los tres documentos a nombre de la empresa pendiente: abre la verificación y avisa a operaciones', COMPANIES_WRITE, [201, 'Envío registrado', companyVerificationSchema], {
    files: DOCUMENT_FIELDS, texts: motivoText, example: { motivo: 'Documentos entregados en la oficina' },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('La empresa no está pendiente (company_not_pending)') },
  }),
  adminRoute('get', '/admin/empresas/{id}/zonas', 'Zonas de cobertura de la empresa', VIEW_COMPANIES, [200, 'Zonas', zonesList], { responses: adminCompanyNotFound }),
  adminRoute('post', '/admin/empresas/{id}/zonas', 'Agregar una zona a la empresa (con idSector o texto)', COMPANIES_WRITE, [201, 'Zona creada', zoneSchema], {
    body: withAdminReason(newZoneSchema, 'NuevaZonaAdmin'), example: { idSector: '00000000-0000-4000-8000-000000000001', motivo: 'La empresa amplía su cobertura' },
    responses: { ...withReason, ...adminCompanyNotFound },
  }),
  adminRoute('patch', '/admin/empresas/{id}/zonas/{idZona}', 'Editar una zona de la empresa', COMPANIES_WRITE, [200, 'Zona', zoneSchema], {
    body: withAdminReason(zoneChangeSchema, 'CambioZonaAdmin'), example: { zona: 'Piantini', motivo: 'Corrección pedida por la empresa' },
    responses: { ...withReason, ...adminCompanyNotFound },
  }),
  adminRoute('delete', '/admin/empresas/{id}/zonas/{idZona}', 'Borrar una zona sin personal', COMPANIES_WRITE, [204, 'Zona borrada'], {
    body: adminReasonBodySchema, example: { motivo: 'La empresa dejó de cubrir la zona' },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('La zona tiene personal (zone_has_staff)') },
  }),
  adminRoute('get', '/admin/empresas/{id}/servicios', 'Categorías que ofrece la empresa con su precio y duración', VIEW_COMPANIES, [200, 'Servicios', servicesList], { responses: adminCompanyNotFound }),
  adminRoute('put', '/admin/empresas/{id}/servicios/{idCategoria}', 'Ofrecer una categoría o cambiar precio, duración, descripción o activo (las reservas existentes conservan su precio)', COMPANIES_WRITE, [200, 'Servicio', companyServiceSchema], {
    body: withAdminReason(servicePriceSchema, 'PrecioServicioAdmin'), example: { precioCentavos: 260_000, motivo: 'Nuevo precio acordado con la empresa' },
    responses: { ...withReason, ...adminCompanyNotFound },
  }),
  adminRoute('delete', '/admin/empresas/{id}/servicios/{idCategoria}', 'Dejar de ofrecer una categoría', COMPANIES_WRITE, [204, 'Servicio retirado'], {
    body: adminReasonBodySchema, example: { motivo: 'La empresa ya no ofrece el servicio' }, responses: { ...withReason, ...adminCompanyNotFound },
  }),
  adminRoute('get', '/admin/empresas/{id}/servicios-adicionales', 'Servicios adicionales que ofrece la empresa', VIEW_COMPANIES, [200, 'Adicionales', addonsList], { responses: adminCompanyNotFound }),
  adminRoute('put', '/admin/empresas/{id}/servicios-adicionales/{idServicioAdicional}', 'Ofrecer un adicional o cambiar su precio o activo', COMPANIES_WRITE, [200, 'Adicional', companyAddonSchema], {
    body: withAdminReason(addonPriceSchema, 'PrecioAdicionalAdmin'), example: { precioCentavos: 55_000, motivo: 'Nuevo precio acordado con la empresa' },
    responses: { ...withReason, ...adminCompanyNotFound },
  }),
  adminRoute('delete', '/admin/empresas/{id}/servicios-adicionales/{idServicioAdicional}', 'Dejar de ofrecer un adicional', COMPANIES_WRITE, [204, 'Adicional retirado'], {
    body: adminReasonBodySchema, example: { motivo: 'La empresa ya no ofrece el adicional' }, responses: { ...withReason, ...adminCompanyNotFound },
  }),
  adminRoute('get', '/admin/empresas/{id}/cupos', 'Cupos de la empresa en un rango (por defecto, los próximos 31 días)', VIEW_COMPANIES, [200, 'Página de cupos', slotsPageSchema], {
    query: companySlotsQuerySchema, responses: { ...adminCompanyNotFound, 400: { description: 'Rango inválido (máximo 31 días)', schema: errorSchema } },
  }),
  adminRoute('post', '/admin/empresas/{id}/cupos', 'Abrir un cupo futuro a nombre de la empresa (mismas reglas; advertencia si la capacidad supera al personal)', COMPANIES_WRITE, [201, 'Cupo creado', companySlotSchema], {
    body: withAdminReason(newSlotSchema, 'NuevoCupoAdmin'), example: { inicio: '2030-01-07T13:00:00.000Z', fin: '2030-01-07T16:00:00.000Z', capacidad: 2, motivo: 'Cupo pedido por la empresa' },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('Ya hay un cupo en esa franja (duplicate_slot)') },
  }),
  adminRoute('patch', '/admin/empresas/{id}/cupos/{idCupo}', 'Cambiar la capacidad o el horario de un cupo', COMPANIES_WRITE, [200, 'Cupo', companySlotSchema], {
    body: withAdminReason(slotChangeSchema, 'CambioCupoAdmin'), example: { capacidad: 3, motivo: 'La empresa sumó personal' },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('Capacidad menor que los ocupados, cupo con reservas, pasado o franja repetida') },
  }),
  adminRoute('delete', '/admin/empresas/{id}/cupos/{idCupo}', 'Borrar un cupo sin reservas', COMPANIES_WRITE, [204, 'Cupo borrado'], {
    body: adminReasonBodySchema, example: { motivo: 'Cupo abierto por error' },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('El cupo tiene reservas (slot_has_bookings)') },
  }),
  adminRoute('get', '/admin/empresas/{id}/responsables', 'Responsables de la empresa', VIEW_COMPANIES, [200, 'Responsables', managersList], { responses: adminCompanyNotFound }),
  adminRoute('post', '/admin/empresas/{id}/responsables', 'Invitar a un responsable sin contraseña (D-1): Auth le envía el correo para fijarla', COMPANIES_WRITE, [201, 'Responsable invitado', invitedManagerSchema], {
    body: inviteManagerAdminBodySchema,
    example: { nombres: 'Marta', apellidos: 'Díaz', correo: 'marta@limpiezatotal.do', versionPolitica: '1.0', motivo: 'Nueva encargada de la empresa' },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('No se pudo crear la cuenta con esos datos (account_not_created)') },
  }),
  adminRoute('patch', '/admin/responsables/{id}', 'Cambiar nombres, apellidos o teléfono de un responsable (suspender, reactivar y borrar siguen por /admin/cuentas/responsable/{id})', COMPANIES_WRITE, [200, 'Cuenta', accountSchema], {
    body: managerChangeBodySchema, example: { telefono: '809-555-0111', motivo: 'El responsable cambió de número' },
    responses: { ...withReason, 404: { description: 'Responsable no encontrado (account_not_found)', schema: errorSchema } },
  }),
];

const STAFF_WRITE = 'superadmin y operaciones';
const adminStaffNotFound = { 404: { description: 'Personal no encontrado (staff_not_found)', schema: errorSchema } };

/**
 * Administración: personal (BACKEND-3 G5, D-1, D-31). Los cuerpos son los de la empresa más `motivo`, sin contraseña;
 * cada escritura deja la bitácora con el valor anterior, el nuevo y el motivo (nunca rutas de archivos ni documentos).
 */
const ADMIN_STAFF_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('get', '/admin/empresas/{id}/personal', 'Personal de la empresa', VIEW_ACCOUNTS, [200, 'Personal', staffList], { responses: adminCompanyNotFound }),
  adminRoute('post', '/admin/empresas/{id}/personal', 'Alta de personal sin contraseña (D-1) en una zona de la empresa, con categorías y horario; queda pendiente de verificación y los documentos se suben después', STAFF_WRITE, [201, 'Personal creado', createdStaffSchema], {
    body: newStaffAdminBodySchema,
    example: {
      nombres: 'Ana', apellidos: 'Gómez', correo: 'ana@limpia.do', versionPolitica: '1.0', idZona: '00000000-0000-4000-8000-000000000001',
      categorias: ['00000000-0000-4000-8000-000000000002'], horarios: [{ dia: 1, horaInicio: '08:00', horaFin: '17:00' }], motivo: 'Alta pedida por la empresa',
    },
    responses: { ...withReason, ...adminCompanyNotFound, ...conflict('No se pudo crear la cuenta con esos datos (account_not_created)') },
  }),
  adminRoute('get', '/admin/personal/{id}', 'Detalle del personal: categorías, horario y verificaciones', VIEW_ACCOUNTS, [200, 'Personal', staffDetailSchema], { responses: adminStaffNotFound }),
  adminRoute('patch', '/admin/personal/{id}', 'Editar datos, zona, disponibilidad, categorías y horario; una zona de otra empresa es 409 staff_company_change (se da de baja en una y de alta en otra)', STAFF_WRITE, [200, 'Personal', staffDetailSchema], {
    body: staffChangeAdminBodySchema, example: { estadoDisponibilidad: 'vacaciones', motivo: 'Vacaciones avisadas por la empresa' },
    responses: { ...withReason, ...adminStaffNotFound, ...conflict('La zona es de otra empresa: un personal no cambia de empresa (staff_company_change)') },
  }),
  adminRoute('put', '/admin/personal/{id}/foto', 'Subir o reemplazar la foto del personal (JPG o PNG; se reduce a 800 px y se borra la anterior)', STAFF_WRITE, [200, 'Personal con la foto nueva', staffDetailSchema], {
    files: [STAFF_PHOTO_FIELD], texts: motivoText, example: { motivo: 'Foto enviada por la empresa' }, responses: { ...withReason, ...adminStaffNotFound },
  }),
  adminRoute('post', '/admin/personal/{id}/documentos', 'Subir la cédula y los antecedentes a nombre de la empresa mientras el personal no esté verificado (D-31)', STAFF_WRITE, [201, 'Envío registrado', staffDetailSchema], {
    files: STAFF_DOCUMENT_FIELDS, texts: motivoText, example: { motivo: 'Documentos entregados en la oficina' },
    responses: { ...withReason, ...adminStaffNotFound, ...conflict('El personal ya está verificado (staff_verified)') },
  }),
];

/**
 * Administración: hogares (BACKEND-3 G3, DEC-12, D-1). Los cuerpos son los del hogar más `motivo`; cada escritura deja
 * la bitácora con el valor anterior, el nuevo y el motivo.
 */
const ADMIN_HOUSEHOLD_ROUTES: readonly DocumentedRoute[] = [
  adminRoute('post', '/admin/cuentas/hogar', 'Alta de un hogar sin contraseña: Auth le envía el correo para fijarla (el mismo de la recuperación, D-1); queda con creado_por_administrador', HOUSEHOLDS, [201, 'Hogar creado', createdHouseholdSchema], {
    body: newHouseholdBodySchema,
    example: { nombres: 'Ana', apellidos: 'Pérez', correo: 'ana.perez@example.com', telefono: '809-555-0101', versionPolitica: '1.0', motivo: 'Alta pedida por teléfono' },
    responses: { ...withReason, ...conflict('No se pudo crear la cuenta con esos datos (account_not_created)') },
  }),
  adminRoute('patch', '/admin/cuentas/hogar/{id}', 'Cambiar nombres, apellidos, teléfono principal o correo (el correo por el cambio de credenciales)', HOUSEHOLDS, [200, 'Cuenta', accountSchema], {
    body: householdChangeBodySchema, example: { telefono: '809-555-0102', motivo: 'El cliente cambió de número' },
    responses: { ...withReason, ...householdNotFound, ...conflict('El correo no se pudo cambiar (email_not_changed)') },
  }),
  adminRoute('get', '/admin/cuentas/hogar/{id}/direcciones', 'Direcciones del hogar', VIEW_ACCOUNTS, [200, 'Direcciones', addressesList], { responses: householdNotFound }),
  adminRoute('post', '/admin/cuentas/hogar/{id}/direcciones', 'Agregar una dirección al hogar (con idSector o texto)', HOUSEHOLDS, [201, 'Dirección creada', addressSchema], {
    body: withAdminReason(newAddressSchema, 'NuevaDireccionAdmin'),
    example: { calle: 'Calle 1 #2', sector: 'Piantini', ciudad: 'Santo Domingo', motivo: 'Dirección dictada por el cliente' },
    responses: { ...withReason, ...householdNotFound },
  }),
  adminRoute('patch', '/admin/cuentas/hogar/{id}/direcciones/{idDireccion}', 'Cambiar una dirección del hogar o marcarla principal', HOUSEHOLDS, [200, 'Dirección', addressSchema], {
    body: withAdminReason(addressChangeSchema, 'CambioDireccionAdmin'), example: { alias: 'Casa', motivo: 'Corrección pedida por el cliente' },
    responses: { ...withReason, ...householdNotFound },
  }),
  adminRoute('delete', '/admin/cuentas/hogar/{id}/direcciones/{idDireccion}', 'Borrar una dirección del hogar (las reservas guardan su propia copia de la dirección)', HOUSEHOLDS, [204, 'Borrada'], {
    body: adminReasonBodySchema, example: { motivo: 'El cliente se mudó' }, responses: { ...withReason, ...householdNotFound },
  }),
  adminRoute('get', '/admin/cuentas/hogar/{id}/telefonos', 'Teléfonos del hogar (DEC-12)', VIEW_ACCOUNTS, [200, 'Teléfonos', phonesList], { responses: householdNotFound }),
  adminRoute('post', '/admin/cuentas/hogar/{id}/telefonos', 'Agregar un teléfono al hogar (máximo 5)', HOUSEHOLDS, [201, 'Teléfono creado', phoneSchema], {
    body: withAdminReason(newPhoneSchema, 'NuevoTelefonoAdmin'), example: { numero: '809-555-0103', tipo: 'casa', motivo: 'Teléfono adicional del cliente' },
    responses: { ...withReason, ...householdNotFound, ...conflict('El hogar ya tiene 5 teléfonos (phone_limit)') },
  }),
  adminRoute('patch', '/admin/cuentas/hogar/{id}/telefonos/{idTelefono}', 'Cambiar un teléfono del hogar o marcarlo principal', HOUSEHOLDS, [200, 'Teléfono', phoneSchema], {
    body: withAdminReason(phoneChangeSchema, 'CambioTelefonoAdmin'), example: { principal: true, motivo: 'El cliente prefiere este número' },
    responses: { ...withReason, ...householdNotFound },
  }),
  adminRoute('delete', '/admin/cuentas/hogar/{id}/telefonos/{idTelefono}', 'Borrar un teléfono del hogar', HOUSEHOLDS, [204, 'Borrado'], {
    body: adminReasonBodySchema, example: { motivo: 'Número dado de baja' }, responses: { ...withReason, ...householdNotFound },
  }),
  adminRoute('get', '/admin/cuentas/hogar/{id}/metodos-pago', 'Métodos de pago guardados: tipo, marca, últimos 4 dígitos y vencimiento; nunca el token (sesión sensible)', VIEW_ACCOUNTS, [200, 'Métodos de pago', adminPaymentMethodsSchema], {
    responses: householdNotFound,
  }),
  adminRoute('delete', '/admin/cuentas/hogar/{id}/metodos-pago/{idMetodoPago}', 'Borrar un método de pago del hogar (no se crean desde el administrador)', HOUSEHOLDS, [204, 'Borrado'], {
    body: adminReasonBodySchema, example: { motivo: 'Tarjeta reportada como perdida' }, responses: { ...withReason, ...householdNotFound },
  }),
];

/** Ruta de cuenta para todos los roles (401; 403 por cuenta inactiva o personal sin verificar). */
function accountRoute(method: Method, path: string, summary: string, ok: [number, string, z.ZodType?], extra: Partial<DocumentedRoute> = {}): DocumentedRoute {
  const [code, description, schema] = ok;
  return {
    method, path, summary, tag: 'cuenta', public: false, ...extra,
    responses: {
      [code]: { description, ...(schema ? { schema: schema } : {}) },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Sin acceso con esta cuenta', schema: errorSchema },
      ...extra.responses,
    },
  };
}

/** Notificaciones propias (CP7.1, RF-09). */
const NOTIFICATION_ROUTES: readonly DocumentedRoute[] = [
  accountRoute('get', '/notificaciones', 'Notificaciones propias: las no leídas primero', [200, 'Página de notificaciones', notificationsPageSchema], {
    query: notificationsQuerySchema,
  }),
  accountRoute('patch', '/notificaciones/{id}/leida', 'Marcar una notificación propia como leída', [204, 'Leída'], {
    responses: { 404: { description: 'Notificación no encontrada o ajena', schema: errorSchema } },
  }),
  accountRoute('post', '/notificaciones/leer-todas', 'Marcar todas las notificaciones propias como leídas', [200, 'Cantidad marcada', readAllSchema]),
  accountRoute('post', '/dispositivos', 'Registrar o refrescar el dispositivo para avisos push (idempotente; un token de otra cuenta pasa a esta)', [204, 'Dispositivo registrado'], {
    body: registerDeviceSchema,
    example: { token: 'token-de-fcm-del-dispositivo', plataforma: 'android' },
  }),
  accountRoute('delete', '/dispositivos/{token}', 'Borrar un dispositivo propio (idempotente)', [204, 'Dispositivo borrado']),
];

export const DOCUMENTED_ROUTES: readonly DocumentedRoute[] = [
  ...HOUSEHOLD_DATA_ROUTES,
  ...BOOKING_ROUTES,
  ...PAYMENT_ROUTES,
  ...TICKET_ROUTES,
  ...TRACKING_ROUTES,
  ...REVIEW_ROUTES,
  ...COMPANY_PROFILE_ROUTES,
  ...TEAM_ROUTES,
  ...SCHEDULE_ROUTES,
  ...COMPANY_BOOKING_ROUTES,
  ...COMPANY_INSIGHTS_ROUTES,
  ...STAFF_ROUTES,
  ...ADMIN_CERTIFICATION_ROUTES,
  ...ADMIN_ACCOUNT_ROUTES,
  ...ADMIN_PAYMENT_ROUTES,
  ...ADMIN_SUPPORT_ROUTES,
  ...ADMIN_BOOKING_ROUTES,
  ...ADMIN_SETTINGS_ROUTES,
  ...ADMIN_REPORT_ROUTES,
  ...ADMIN_SECTOR_ROUTES,
  ...ADMIN_HOUSEHOLD_ROUTES,
  ...ADMIN_COMPANY_ROUTES,
  ...ADMIN_STAFF_ROUTES,
  ...NOTIFICATION_ROUTES,
  {
    method: 'get', path: '/catalogo/sectores', summary: 'Sectores activos del catálogo, por nombre (público; BACKEND-3, DEC-08)', tag: 'catalogo', public: true,
    query: publicSectorsQuerySchema, responses: { 200: { description: 'Sectores', schema: publicSectorsSchema } },
  },
  {
    method: 'get',
    path: '/catalogo/categorias',
    summary: 'Categorías de servicio (público)',
    tag: 'catalogo',
    public: true,
    responses: { 200: { description: 'Categorías', schema: categoriesSchema } },
  },
  {
    method: 'get',
    path: '/catalogo/servicios-adicionales',
    summary: 'Servicios adicionales (público)',
    tag: 'catalogo',
    public: true,
    responses: { 200: { description: 'Servicios adicionales', schema: addonServicesSchema } },
  },
  {
    method: 'get',
    path: '/hogar/empresas',
    summary: 'Comparar empresas certificadas que cubren la dirección y ofrecen la categoría (RF-02, D-36, D-37)',
    tag: 'hogar',
    public: false,
    query: comparisonQuerySchema,
    responses: {
      200: { description: 'Página de empresas', schema: companiesPageSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo hogares', schema: errorSchema },
    },
  },
  {
    method: 'get',
    path: '/hogar/empresas/destacadas',
    summary: 'Hasta 6 empresas certificadas por calificación y total de reseñas, con su precio desde (DC-15)',
    tag: 'hogar',
    public: false,
    responses: {
      200: { description: 'Empresas destacadas', schema: featuredCompaniesSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo hogares', schema: errorSchema },
    },
  },
  {
    method: 'get',
    path: '/hogar/empresas/{id}',
    summary: 'Ficha de una empresa con servicios, adicionales, zonas y reseñas visibles (RF-03)',
    tag: 'hogar',
    public: false,
    query: profileQuerySchema,
    responses: {
      200: { description: 'Ficha', schema: companyDetailSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo hogares', schema: errorSchema },
    },
  },
  {
    method: 'get',
    path: '/hogar/empresas/{id}/cupos',
    summary: 'Cupos futuros con capacidad libre de una empresa para una categoría',
    tag: 'hogar',
    public: false,
    query: slotsQuerySchema,
    responses: {
      200: { description: 'Cupos', schema: slotsSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo hogares', schema: errorSchema },
    },
  },  {
    method: 'get',
    path: '/salud',
    summary: 'Vivacidad: el proceso responde',
    tag: 'salud',
    public: true,
    responses: { 200: { description: 'La API está viva', schema: healthStatusSchema } },
  },
  {
    method: 'get',
    path: '/salud/listo',
    summary: 'Preparación: base de datos y Auth responden',
    tag: 'salud',
    public: true,
    responses: {
      200: { description: 'Todas las dependencias responden', schema: healthStatusSchema },
      503: { description: 'Alguna dependencia no responde', schema: healthStatusSchema },
    },
  },
  {
    method: 'patch',
    path: '/yo/credenciales',
    summary: 'Cambiar el correo o la contraseña propios (cierra las demás sesiones si cambia la contraseña)',
    tag: 'cuenta',
    public: false,
    body: ownCredentialsSchema,
    example: { correo: 'nuevo@ejemplo.do' },
    responses: {
      204: { description: 'Credenciales actualizadas' },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Sin acceso con esta cuenta', schema: errorSchema },
      409: { description: 'El correo no se pudo cambiar', schema: errorSchema },
    },
  },
  {
    method: 'post',
    path: '/yo/cerrar-sesiones',
    summary: 'Cerrar todas las sesiones o todas menos la actual',
    tag: 'cuenta',
    public: false,
    body: closeSessionsSchema,
    example: { alcance: 'otras' },
    responses: {
      204: { description: 'Sesiones cerradas' },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Sin acceso con esta cuenta', schema: errorSchema },
    },
  },
  {
    method: 'post',
    path: '/registro/hogar',
    summary: 'Registro de un hogar: credencial, perfil, teléfono opcional y consentimiento (RN-14)',
    tag: 'registro',
    public: true,
    body: householdRegistrationSchema,
    example: { nombres: 'Ana', apellidos: 'Pérez', correo: 'ana@ejemplo.do', contrasena: 'Ejemplo2026', versionPolitica: '1.0' },
    responses: {
      201: { description: 'Cuenta creada', schema: createdProfileSchema },
      409: { description: 'No se pudo completar el registro con esos datos', schema: errorSchema },
    },
  },
  {
    method: 'post',
    path: '/registro/hogar/completar',
    summary: 'Completar el perfil de hogar de una cuenta de Google sin rol (D-33)',
    tag: 'registro',
    public: false,
    body: completeHouseholdSchema,
    example: { nombres: 'Ana', apellidos: 'Pérez', versionPolitica: '1.0' },
    responses: {
      201: { description: 'Perfil creado', schema: createdProfileSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'La cuenta no es de Google o ya tiene rol', schema: errorSchema },
      409: { description: 'El registro ya estaba completo', schema: errorSchema },
    },
  },
  {
    method: 'post',
    path: '/registro/empresa',
    summary: 'Registro de una empresa: queda pendiente de certificación con su responsable invitado (D-30)',
    tag: 'registro',
    public: true,
    body: companyRegistrationSchema,
    example: {
      empresa: { razonSocial: 'Limpia SRL', nombreComercial: 'Limpia', rnc: '101234567', correoEmpresarial: 'info@limpia.do', telefono: '809-555-0000', direccionFiscal: 'Calle 1' },
      zonas: [{ zona: 'Piantini', provincia: 'Distrito Nacional' }],
      responsable: { nombres: 'Rosa', apellidos: 'Díaz', correo: 'rosa@limpia.do', contrasena: 'Ejemplo2026' },
      versionPolitica: '1.0',
    },
    files: DOCUMENT_FIELDS,
    responses: {
      201: { description: 'Empresa registrada', schema: registeredCompanySchema },
      409: { description: 'RNC o correo ya registrados, o registro no completado', schema: errorSchema },
    },
  },
  {
    method: 'get',
    path: '/yo',
    summary: 'Perfil propio y su estado según el rol',
    tag: 'cuenta',
    public: false,
    responses: {
      200: { description: 'Perfil', schema: ownProfileSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Sin acceso con esta cuenta', schema: errorSchema },
    },
  },
  {
    method: 'patch',
    path: '/yo',
    summary: 'Cambiar los datos editables del perfil propio (lista blanca por rol; el administrador no tiene teléfono)',
    tag: 'cuenta',
    public: false,
    body: profileChangeSchemaWithPhone,
    example: { telefono: '809-555-0101' },
    responses: {
      200: { description: 'Perfil actualizado', schema: ownProfileSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Sin acceso con esta cuenta', schema: errorSchema },
    },
  },
  {
    method: 'post',
    path: '/yo/consentimiento',
    summary: 'Aceptar una versión nueva de la política de privacidad',
    tag: 'cuenta',
    public: false,
    body: consentSchema,
    example: { versionPolitica: '1.1' },
    responses: {
      204: { description: 'Consentimiento registrado' },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Sin acceso con esta cuenta', schema: errorSchema },
    },
  },
  {
    method: 'post',
    path: '/yo/solicitud-supresion',
    summary: 'Solicitar la supresión de los datos propios: abre un ticket para operaciones (D-39)',
    tag: 'cuenta',
    public: false,
    body: erasureRequestSchema,
    example: { motivo: 'Ya no uso la app' },
    responses: {
      201: { description: 'Solicitud registrada', schema: createdTicketSchema },
      401: { description: 'Sin sesión válida', schema: errorSchema },
      403: { description: 'Solo un hogar puede solicitarla', schema: errorSchema },
    },
  },
];

/** Respuestas de error comunes a toda ruta. */
const COMMON_ERRORS: Record<number, string> = {
  400: 'Petición inválida',
  404: 'No encontrado',
  409: 'Conflicto',
  413: 'Cuerpo demasiado grande',
  429: 'Demasiadas peticiones',
  500: 'Error interno',
};

/** Reescribe en todo el árbol los `#/$defs/<id>` de zod hacia `#/components/schemas/<id>`. */
function rewriteRefs<T>(node: T): T {
  if (Array.isArray(node)) return node.map(rewriteRefs) as T;
  if (node !== null && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [
      key, key === '$ref' && typeof value === 'string' ? value.replace('#/$defs/', '#/components/schemas/') : rewriteRefs(value),
    ])) as T;
  }
  return node;
}

function reference(schema: z.ZodType, components: Record<string, unknown>): Record<string, unknown> {
  const id = z.globalRegistry.get(schema)?.id;
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', unrepresentable: 'any' }) as Record<string, unknown>;
  delete json.$schema;
  // Los esquemas con `id` anidados (elementos de una lista, por ejemplo) llegan en `$defs`: todos pasan a
  // `components.schemas` y sus `$ref` se reescriben, para que ninguna referencia apunte a algo que no existe (PB-52).
  const definitions = (json.$defs ?? {}) as Record<string, unknown>;
  delete json.$defs;
  for (const [name, definition] of Object.entries(definitions)) components[name] = rewriteRefs(definition);
  // Con `id` en el esquema raíz, zod devuelve `{ $ref: '#/$defs/<id>', $defs: { <id>: … } }`: se toma la definición.
  if (!id) return rewriteRefs(json);
  components[id] = components[id] ?? rewriteRefs(json);
  return { $ref: `#/components/schemas/${id}` };
}

/** Un parámetro `in: query` por clave del esquema de consulta. */
function queryParams(route: DocumentedRoute): Record<string, unknown>[] {
  if (!route.query) return [];
  return Object.entries(route.query.shape).map(([name, schema]) => {
    const json = z.toJSONSchema(schema as z.ZodType, { target: 'draft-2020-12', unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
    delete json.$schema;
    return { name, in: 'query', required: !(schema as z.ZodType).safeParse(undefined).success, schema: json };
  });
}

/** Cuerpo JSON, o multipart con el JSON en `datos` y un archivo binario por campo. */
function bodyOf(route: DocumentedRoute, schemas: Record<string, unknown>): Record<string, unknown> {
  const files = Object.fromEntries((route.files ?? []).map((a) => [a, { type: 'string', format: 'binary' }]));
  // Subida solo de archivos (sin JSON en `datos`): logo, reenvío de documentos, evidencias con sus textos.
  if (!route.body) {
    const multiple = Object.fromEntries(Object.entries(route.multiFiles ?? {}).map(([field, { min: min, max: max }]) => [
      field, { type: 'array', minItems: min, maxItems: max, items: { type: 'string', format: 'binary' } },
    ]));
    const texts = Object.fromEntries(Object.entries(route.texts?.shape ?? {}).map(([field, fieldSchema]) => {
      const json = z.toJSONSchema(fieldSchema as z.ZodType, { target: 'draft-2020-12', unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
      delete json.$schema;
      return [field, json];
    }));
    const required = [...(route.files ?? []), ...Object.entries(route.multiFiles ?? {}).filter(([, v]) => v.min > 0).map(([field]) => field)];
    return { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required, properties: { ...files, ...multiple, ...texts } } } } };
  }
  const schema = reference(route.body, schemas);
  const example = route.example === undefined ? {} : { example: route.example };
  if (!route.files) return { required: true, content: { 'application/json': { schema, ...example } } };
  return {
    required: true,
    content: {
      'multipart/form-data': {
        schema: {
          type: 'object',
          required: ['datos', ...route.files],
          properties: { datos: { type: 'string', description: 'JSON con el esquema indicado', contentMediaType: 'application/json', contentSchema: schema }, ...files },
        },
      },
    },
  };
}

export function generateOpenApiDocument(routes: readonly DocumentedRoute[] = DOCUMENTED_ROUTES): Record<string, unknown> {
  const schemas: Record<string, unknown> = {};
  const refError = reference(errorSchema, schemas);
  const paths: Record<string, Record<string, unknown>> = {};

  const sorted = [...routes].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  for (const path of sorted) {
    const responses: Record<string, unknown> = {};
    for (const [code, r] of Object.entries(path.responses)) {
      responses[code] = {
        description: r.description,
        ...(r.schema ? { content: { 'application/json': { schema: reference(r.schema, schemas) } } } : {}),
      };
    }
    for (const [code, description] of Object.entries(COMMON_ERRORS)) {
      if (!(code in responses)) {
        responses[code] = { description: description, content: { 'application/json': { schema: refError } } };
      }
    }
    paths[path.path] ??= {};
    paths[path.path]![path.method] = {
      summary: path.summary,
      tags: [path.tag],
      ...(path.public ? { security: [] } : {}),
      ...(path.body || path.files || path.multiFiles ? { requestBody: bodyOf(path, schemas) } : {}),
      parameters: [
        { name: 'X-Correlation-Id', in: 'header', required: false, schema: { type: 'string', pattern: '^[A-Za-z0-9._-]{8,64}$' } },
        ...(path.headers ?? []).map((c) => ({ name: c.name, in: 'header', required: c.required, description: c.description, schema: { type: 'string' } })),
        ...queryParams(path),
      ],
      responses: responses,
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
      schemas: Object.fromEntries(Object.entries(schemas).sort(([a], [b]) => a.localeCompare(b))),
    },
  };
}