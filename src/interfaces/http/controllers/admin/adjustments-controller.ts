import type { RequestHandler } from 'express';
import type { Adjustment, AdminAdjustmentsService } from '../../../../application/payments/contract.js';
import { resourceId } from '../../params.js';
import { getActor, getAdminReason } from '../../request-context.js';
import { adjustmentsQuerySchema, newAdjustmentSchema, voidAdjustmentSchema } from '../../schemas/admin/adjustments.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

/** BACKEND-3 G8: un ajuste de dinero en la forma del contrato (`AjusteFinanciero`). */
export const toAdjustment = (a: Adjustment) => ({
  idAjuste: a.adjustmentId, idEmpresa: a.companyId, empresa: a.companyName, idReserva: a.bookingId, codigoReserva: a.bookingCode, tipo: a.kind,
  montoCentavos: a.amountCents, motivo: a.reason, idAdministrador: a.adminId, estadoLiquidacion: a.settlementState,
  fechaLiquidacion: a.settledAt?.toISOString() ?? null, anulado: a.voided, fechaCreacion: a.createdAt.toISOString(),
});

type Handler = (svc: AdminAdjustmentsService) => RequestHandler;

export const listAdjustmentsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(adjustmentsQuerySchema, req);
  const p = await svc.list(getActor(res), {
    ...(q.idEmpresa ? { companyId: q.idEmpresa } : {}), ...(q.idReserva ? { bookingId: q.idReserva } : {}), ...(q.tipo ? { kind: q.tipo } : {}),
    ...(q.estadoLiquidacion ? { settlementState: q.estadoLiquidacion } : {}), ...(q.anulado ? { voided: q.anulado === 'true' } : {}),
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({ elementos: p.items.map(toAdjustment), pagina: p.page, limite: p.limit, total: p.total });
};

export const createAdjustmentController: Handler = (svc) => async (req, res) => {
  const b = parseBody(newAdjustmentSchema, req);
  const a = await svc.create(getActor(res), {
    companyId: b.idEmpresa, ...(b.idReserva ? { bookingId: b.idReserva } : {}), kind: b.tipo, amountCents: b.montoCentavos,
  }, getAdminReason(res));
  res.status(201).json(toAdjustment(a));
};

export const voidAdjustmentController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  parseBody(voidAdjustmentSchema, req);
  res.json(toAdjustment(await svc.void(getActor(res), id, getAdminReason(res))));
};
