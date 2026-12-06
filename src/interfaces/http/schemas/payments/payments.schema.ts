import { z } from 'zod';

/** Exactamente uno: un método guardado propio o el tipo para pagar con una tarjeta nueva en la página alojada. */
export const startPaymentSchema = z.strictObject({
  idMetodoPago: z.uuid().optional(),
  metodoPagoTipo: z.enum(['tarjeta_credito', 'tarjeta_debito', 'transferencia']).optional(),
}).refine((b) => (b.idMetodoPago === undefined) !== (b.metodoPagoTipo === undefined), { message: 'Indique idMetodoPago o metodoPagoTipo (uno solo)' })
  .meta({ id: 'IniciarPago' });
export const paymentSessionSchema = z.object({ referencia: z.string(), urlPago: z.string(), expira: z.string() }).meta({ id: 'SesionPago' });
export const paymentStatusSchema = z.object({
  pago: z.object({ estado: z.enum(['pendiente', 'aprobado', 'rechazado', 'reembolsado']), montoCobradoCentavos: z.number().int(),
    metodoPago: z.enum(['tarjeta_credito', 'tarjeta_debito', 'transferencia']), fechaTransaccion: z.string().nullable(),
    montoReembolsadoCentavos: z.number().int() }).nullable(),
  intentos: z.array(z.object({ referencia: z.string(), resultado: z.enum(['pendiente', 'aprobado', 'rechazado', 'sin_respuesta']), fecha: z.string() })),
}).meta({ id: 'EstadoPago' });
/** CO-3: historial de pagos del hogar. */
export const paymentHistoryQuerySchema = z
  .strictObject({ pagina: z.coerce.number().int().min(1).max(10_000).optional(), limite: z.coerce.number().int().min(1).max(50).optional() })
  .meta({ id: 'ConsultaHistorialPagos' });
export const paymentHistoryPageSchema = z.object({
  elementos: z.array(z.object({
    idPago: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), estado: z.enum(['pendiente', 'aprobado', 'rechazado', 'reembolsado']),
    montoCobradoCentavos: z.number().int(), montoReembolsadoCentavos: z.number().int(),
    metodoPago: z.enum(['tarjeta_credito', 'tarjeta_debito', 'transferencia']),
    marca: z.enum(['visa', 'mastercard', 'american_express', 'otra']).nullable().describe('Marca de la tarjeta; nula en transferencias, en métodos anteriores o si el método ya no existe'),
    ultimosDigitos: z.string().nullable().describe('Últimos 4 dígitos del método guardado; nulo si ya no existe'),
    fechaTransaccion: z.string().nullable(), fechaCreacion: z.string(),
    empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string() }).optional().describe('La empresa de la reserva'),
  }).meta({ id: 'PagoDelHistorial' })),
  pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
}).meta({ id: 'PaginaHistorialPagos' });
export const receivedNotificationSchema = z.object({ recibido: z.literal(true), referencia: z.string(), resultado: z.string() }).meta({ id: 'NotificacionRecibida' });
export const paymentPageQuerySchema = z.strictObject({ resultado: z.enum(['aprobado', 'rechazado']) }).meta({ id: 'ConsultaPaginaPago' });