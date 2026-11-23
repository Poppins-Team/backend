import type { RequestHandler } from 'express';
import type { CheckoutService, GatewaySimulator } from '../../../../application/payments/contract.js';
import { ErrorValidacion, NoEncontrado } from '../../../../shared/errors.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  esquemaConsultaPaginaPago, esquemaIniciarPago,
} from '../../schemas/payments/payments.schema.js';
import { parseBody, parseQuery } from '../../validation.js';
import { IDEMPOTENCY_KEY } from '../../schemas/bookings/bookings.schema.js';

/** `POST /hogar/reservas/:id/pago`: iniciar un pago (RF-05). */
export function startPaymentController(checkout: CheckoutService): RequestHandler {
  return async (req, res) => {
    const key = req.get('idempotency-key');
    if (!key || !IDEMPOTENCY_KEY.test(key)) {
      throw new ErrorValidacion('Falta la cabecera Idempotency-Key (8 a 100 caracteres: letras, números, - o _)', undefined, 'idempotency_key_requerida');
    }
    const b = parseBody(esquemaIniciarPago, req);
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

/** `POST /pagos/notificacion`: notificación de la pasarela (RF-05). */
export function notificationController(checkout: CheckoutService): RequestHandler {
  return async (req, res) => {
    const raw = (req as { rawBody?: string }).rawBody ?? '';
    const firma = req.get('x-pasarela-firma');
    const result = await checkout.handleNotification(raw, firma);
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
    if (!simulator.enabled) throw new NoEncontrado('Ruta no encontrada', 'ruta_no_encontrada');
    const q = parseQuery(esquemaConsultaPaginaPago, req);
    const ref = req.params.ref;
    if (typeof ref !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(ref)) {
      throw new NoEncontrado('Ruta no encontrada', 'ruta_no_encontrada');
    }
    const { body, signature } = simulator.pay(ref, q.resultado);
    // El mismo camino que la notificación real: firma, consulta S2S y aplicación del resultado.
    const result = await checkout.handleNotification(body, signature);
    res.status(200).json({
      recibido: true,
      referencia: result.reference,
      resultado: result.outcome,
    });
  };
}