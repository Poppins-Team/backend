import type { RequestHandler } from 'express';
import type { AdminPaymentDetail, AdminPaymentSummary, AdminPaymentsService } from '../../../../application/payments/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  esquemaComision, esquemaConsultaConciliacion, esquemaConsultaPagina, esquemaConsultaPagosAdmin, esquemaLiquidacion, esquemaReembolso,
} from '../../schemas/admin/payments.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;
const paging = (q: { pagina?: number | undefined; limite?: number | undefined }) => ({
  ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
});

const toSummary = (p: AdminPaymentSummary) => ({
  idPago: p.paymentId, idReserva: p.bookingId, codigoReserva: p.bookingCode, idEmpresa: p.companyId, empresa: p.companyName, estado: p.state,
  estadoLiquidacion: p.settlementState, metodoPago: p.methodType, montoCobradoCentavos: p.chargedCents, comisionCentavos: p.commissionCents,
  netoCentavos: p.netCents, reembolsadoCentavos: p.refundedCents, fechaTransaccion: iso(p.transactionDate), fechaCreacion: p.createdAt.toISOString(),
});

const toDetail = (p: AdminPaymentDetail) => ({
  ...toSummary(p), referencia: p.reference, estadoReserva: p.bookingState, fechaLiquidacion: iso(p.settledAt),
  intentos: p.attempts.map((a) => ({ referencia: a.reference, resultado: a.result, motivo: a.reason, fecha: a.createdAt.toISOString() })),
});

type Handler = (svc: AdminPaymentsService) => RequestHandler;

export const listPaymentsAdminController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(esquemaConsultaPagosAdmin, req);
  const p = await svc.list(getActor(res), {
    ...(q.estado ? { state: q.estado } : {}), ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}), ...paging(q),
  });
  res.json({ elementos: p.items.map(toSummary), pagina: p.page, limite: p.limit, total: p.total });
};

export const getPaymentAdminController: Handler = (svc) => async (req, res) => {
  res.json(toDetail(await svc.get(getActor(res), resourceId(req))));
};

export const refundPaymentController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaReembolso, req);
  res.json(toDetail(await svc.refund(getActor(res), id, { amountCents: b.montoCentavos, reason: b.motivo })));
};

export const pendingRefundsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(esquemaConsultaPagina, req);
  const p = await svc.pendingRefunds(getActor(res), paging(q));
  res.json({
    elementos: p.items.map((r) => ({
      idEvento: r.eventId, idReserva: r.bookingId, codigoReserva: r.bookingCode, idPago: r.paymentId, montoCentavos: r.amountCents,
      estadoEvento: r.eventState, intentos: r.tries, ultimoError: r.lastError, fechaCreacion: r.createdAt.toISOString(),
    })),
    pagina: p.page, limite: p.limit, total: p.total,
  });
};

export const settlePaymentsController: Handler = (svc) => async (req, res) => {
  const b = parseBody(esquemaLiquidacion, req);
  res.json({ liquidados: (await svc.settle(getActor(res), b.idsPago)).settled });
};

export const reconcileController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(esquemaConsultaConciliacion, req);
  const r = await svc.reconcile(getActor(res), q.fecha);
  res.json({
    fecha: r.day, revisados: r.reviewed, coincidencias: r.matching, truncado: r.truncated,
    diferencias: r.differences.map((d) => ({
      idPago: d.paymentId, codigoReserva: d.bookingCode, referencia: d.reference, tipo: d.kind,
      local: { estado: d.local.state, montoCentavos: d.local.chargedCents },
      pasarela: d.gateway ? { resultado: d.gateway.result, montoCentavos: d.gateway.amountCents } : null,
    })),
  });
};

export const setCommissionController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaComision, req);
  const r = await svc.setCommission(getActor(res), id, b.tasaComision);
  res.json({ idEmpresa: r.companyId, tasaComision: r.commissionRate });
};
