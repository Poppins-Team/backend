import type { RequestHandler } from 'express';
import type { CompanyInsightsService } from '../../../../application/company_operations/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { metricsQuerySchema, companyPaymentsQuerySchema, companyReviewsQuerySchema, reportReviewBodySchema } from '../../schemas/company/insights.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

type Handler = (svc: CompanyInsightsService) => RequestHandler;

/** `GET /empresa/metricas`: JSON o, con `formato=csv`, un archivo CSV para descargar. */
export const metricsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(metricsQuerySchema, req);
  const range = { ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}) };
  if (q.formato === 'csv') {
    const csv = await svc.metricsCsv(getActor(res), range);
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="metricas.csv"').send(csv);
    return;
  }
  const r = await svc.metrics(getActor(res), range);
  const m = r.metrics;
  res.json({
    desde: r.from.toISOString(), hasta: r.to.toISOString(), toleranciaPuntualidadMinutos: r.toleranceMinutes,
    serviciosPorCategoria: m.servicesByCategory.map((c) => ({ idCategoria: c.categoryId, nombre: c.categoryName, completados: c.completed })),
    ingresosBrutosCentavos: m.grossCents, ingresosNetosCentavos: m.netCents, comisionCentavos: m.commissionCents, reembolsadoCentavos: m.refundedCents,
    reservasPagadas: m.paidBookings, ticketPromedioCentavos: m.averageTicketCents,
    tendenciaCalificacion: m.ratingTrend.map((t) => ({ semana: t.weekStart, promedio: t.average, resenas: t.reviews })),
    puntualidad: { medidas: m.punctuality.measured, aTiempo: m.punctuality.onTime, tasa: m.punctuality.rate },
    recompra: { hogares: m.repurchase.households, hogaresQueRepiten: m.repurchase.repeatHouseholds, tasa: m.repurchase.rate },
  });
};

export const companyPaymentsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(companyPaymentsQuerySchema, req);
  const page = await svc.payments(getActor(res), {
    ...(q.estadoLiquidacion ? { settlementState: q.estadoLiquidacion } : {}),
    ...(q.q ? { query: q.q } : {}),
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({
    elementos: page.items.map((p) => ({
      idPago: p.paymentId, idReserva: p.bookingId, codigoReserva: p.bookingCode, fechaReserva: p.bookingDate.toISOString(), estado: p.state,
      montoCobradoCentavos: p.chargedCents, comisionCentavos: p.commissionCents, netoCentavos: p.netCents, reembolsadoCentavos: p.refundedCents,
      estadoLiquidacion: p.settlementState, fechaLiquidacion: p.settledAt?.toISOString() ?? null, fechaTransaccion: p.transactionDate?.toISOString() ?? null,
    })),
    resumen: { netoPorLiquidarCentavos: page.summary.pendingNetCents },
    pagina: page.page, limite: page.limit, total: page.total,
  });
};

export const companyReviewsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(companyReviewsQuerySchema, req);
  const page = await svc.reviews(getActor(res), {
    ...(q.calificacion ? { ratings: q.calificacion } : {}),
    ...(q.orden ? { sort: q.orden } : {}),
    ...(q.direccion ? { direction: q.direccion } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}),
    ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({
    elementos: page.items.map((r) => ({
      idResena: r.reviewId, idReserva: r.bookingId, codigoReserva: r.bookingCode, calificacion: r.rating, comentario: r.comment,
      etiquetas: r.tags, estadoModeracion: r.moderation, fecha: r.createdAt.toISOString(),
    })),
    resumen: {
      promedio: page.summary.average,
      total: page.summary.total,
      porEstrellas: page.summary.byStars,
    },
    pagina: page.page, limite: page.limit, total: page.total,
  });
};

export const reportReviewController: Handler = (svc) => async (req, res) => {
  const body = parseBody(reportReviewBodySchema, req);
  await svc.reportReview(getActor(res), resourceId(req), body.motivo);
  res.status(204).end();
};
