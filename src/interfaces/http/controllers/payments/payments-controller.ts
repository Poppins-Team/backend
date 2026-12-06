import type { RequestHandler } from 'express';
import type { CheckoutService, GatewaySimulator, PaymentHistoryService } from '../../../../application/payments/contract.js';
import { ValidationError, NotFound } from '../../../../shared/errors.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  paymentHistoryQuerySchema, paymentPageQuerySchema, startPaymentSchema,
} from '../../schemas/payments/payments.schema.js';
import { parseBody, parseQuery } from '../../validation.js';
import { IDEMPOTENCY_KEY } from '../../schemas/bookings/bookings.schema.js';

/** `POST /hogar/reservas/:id/pago`: iniciar un pago (RF-05). */
export function startPaymentController(checkout: CheckoutService): RequestHandler {
  return async (req, res) => {
    const key = req.get('idempotency-key');
    if (!key || !IDEMPOTENCY_KEY.test(key)) {
      throw new ValidationError('Falta la cabecera Idempotency-Key (8 a 100 caracteres: letras, números, - o _)', undefined, 'idempotency_key_required');
    }
    const b = parseBody(startPaymentSchema, req);
    const id = resourceId(req, 'id');
    const result = await checkout.start(getActor(res), id, {
      paymentMethodId: b.idMetodoPago,
      methodType: b.metodoPagoTipo,
    }, key);
    res.status(201).json({
      referencia: result.reference,
      urlPago: result.payUrl,
      expira: result.expiresAt.toISOString(),
    });
  };
}

/** `GET /hogar/reservas/:id/pago`: estado del pago. */
export function paymentStatusController(checkout: CheckoutService): RequestHandler {
  return async (req, res) => {
    const id = resourceId(req, 'id');
    const result = await checkout.status(getActor(res), id);
    res.json({
      pago: result.payment ? {
        estado: result.payment.state,
        montoCobradoCentavos: result.payment.chargedCents,
        metodoPago: result.payment.methodType,
        fechaTransaccion: result.payment.transactionDate?.toISOString() ?? null,
        montoReembolsadoCentavos: result.payment.refundedCents,
      } : null,
      intentos: result.attempts.map((a) => ({
        referencia: a.reference,
        resultado: a.result,
        fecha: a.createdAt.toISOString(),
      })),
    });
  };
}

/** `GET /hogar/pagos`: historial de pagos del hogar (CO-3). Sin token ni datos completos de tarjeta. */
export function paymentHistoryController(history: PaymentHistoryService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(paymentHistoryQuerySchema, req);
    const page = await history.list(getActor(res), {
      ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });
    res.json({
      elementos: page.items.map((p) => ({
        idPago: p.paymentId, idReserva: p.bookingId, codigoReserva: p.bookingCode, estado: p.state,
        montoCobradoCentavos: p.chargedCents, montoReembolsadoCentavos: p.refundedCents, metodoPago: p.methodType,
        ultimosDigitos: p.lastDigits, marca: p.brand, fechaTransaccion: p.transactionDate?.toISOString() ?? null, fechaCreacion: p.createdAt.toISOString(),
        ...(p.company ? { empresa: { idEmpresa: p.company.companyId, nombreComercial: p.company.tradeName } } : {}),
      })),
      pagina: page.page, limite: page.limit, total: page.total,
    });
  };
}

/** `POST /pagos/notificacion`: notificación de la pasarela (RF-05). */
export function notificationController(checkout: CheckoutService): RequestHandler {
  return async (req, res) => {
    const raw = (req as { rawBody?: string }).rawBody ?? '';
    const signature = req.get('x-pasarela-firma');
    const result = await checkout.handleNotification(raw, signature);
    res.status(200).json({
      recibido: true,
      referencia: result.reference,
      resultado: result.outcome,
    });
  };
}

/** `GET /pasarela-simulada/pagar/:ref`: página del simulador. */
export function simulatedPayPageController(simulator: GatewaySimulator, checkout: CheckoutService): RequestHandler {
  return async (req, res) => {
    if (!simulator.enabled) throw new NotFound('Ruta no encontrada', 'route_not_found');
    const q = parseQuery(paymentPageQuerySchema, req);
    const ref = req.params.ref;
    if (typeof ref !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(ref)) {
      throw new NotFound('Ruta no encontrada', 'route_not_found');
    }
    const { body, signature } = await simulator.pay(ref, q.resultado);
    // El mismo camino que la notificación real: firma, consulta S2S y aplicación del resultado.
    const result = await checkout.handleNotification(body, signature);
    res.status(200).json({
      recibido: true,
      referencia: result.reference,
      resultado: result.outcome,
    });
  };
}