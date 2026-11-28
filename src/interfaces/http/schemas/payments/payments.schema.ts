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
export const receivedNotificationSchema = z.object({ recibido: z.literal(true), referencia: z.string(), resultado: z.string() }).meta({ id: 'NotificacionRecibida' });
export const paymentPageQuerySchema = z.strictObject({ resultado: z.enum(['aprobado', 'rechazado']) }).meta({ id: 'ConsultaPaginaPago' });