import type { RequestHandler } from 'express';
import type { AuditLogService } from '../../../../application/audit/contract.js';
import type { AddonRecord, CatalogAdminService, CategoryRecord } from '../../../../application/catalog/contract.js';
import { REPORT_TYPES, type IncomeRow, type ReportResult, type ReportsService, type ReportType } from '../../../../application/reports/contract.js';
import { NotFound } from '../../../../shared/errors.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  addonSchema, categoryChangeSchema, auditLogQuerySchema, reportQuerySchema, newCategorySchema,
} from '../../schemas/admin/reports.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const toIncome = (r: Omit<IncomeRow, 'key'>) => ({
  pagos: r.payments, brutoCentavos: r.grossCents, reembolsadoCentavos: r.refundedCents, comisionCentavos: r.commissionCents, netoCentavos: r.netCents,
});

function toReport(r: ReportResult) {
  const base = { tipo: r.type, desde: r.from.toISOString(), hasta: r.to.toISOString() };
  switch (r.type) {
    case 'ingresos':
      return {
        ...base,
        porCategoria: r.income.byCategory.map((x) => ({ clave: x.key, ...toIncome(x) })),
        porMetodoPago: r.income.byMethod.map((x) => ({ clave: x.key, ...toIncome(x) })),
        totales: toIncome(r.income.totals),
        ajustes: {
          cargos: { cantidad: r.income.adjustments.charges.count, montoCentavos: r.income.adjustments.charges.amountCents },
          abonos: { cantidad: r.income.adjustments.credits.count, montoCentavos: r.income.adjustments.credits.amountCents },
        },
      };
    case 'reservas':
    case 'empresas':
      return { ...base, filas: r.rows.map((x) => ({ clave: x.key, cantidad: x.count })) };
    case 'calificaciones':
      return { ...base, tendencia: r.trend.map((x) => ({ mes: x.period, resenas: x.reviews, promedio: x.average })) };
  }
}

/** `:tipo` desconocido es un reporte que no existe (404). */
export const reportController = (svc: ReportsService): RequestHandler => async (req, res) => {
  const type = req.params.tipo;
  if (typeof type !== 'string' || !(REPORT_TYPES as readonly string[]).includes(type)) throw new NotFound('Reporte no encontrado', 'report_not_found');
  const q = parseQuery(reportQuerySchema, req);
  const range = { ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}) };
  if (q.formato === 'csv') {
    const csv = await svc.csv(getActor(res), type as ReportType, range);
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="reporte-${type}.csv"`).send(csv);
    return;
  }
  res.json(toReport(await svc.report(getActor(res), type as ReportType, range)));
};

const toCategory = (c: CategoryRecord) => ({
  idCategoria: c.categoryId, nombre: c.name, descripcion: c.description, precioReferencialCentavos: c.referencePriceCents,
  duracionReferencialMinutos: c.referenceDurationMinutes, fechaCreacion: c.createdAt.toISOString(),
  codigo: c.code, activa: c.active, orden: c.order,
});
const toAddon = (a: AddonRecord) => ({ idServicioAdicional: a.addonId, nombre: a.name });

type Catalog = (svc: CatalogAdminService) => RequestHandler;

export const listCategoriesAdminController: Catalog = (svc) => async (_req, res) => {
  res.json((await svc.listCategories(getActor(res))).map(toCategory));
};
export const getCategoryAdminController: Catalog = (svc) => async (req, res) => {
  res.json(toCategory(await svc.getCategory(getActor(res), resourceId(req))));
};
export const createCategoryController: Catalog = (svc) => async (req, res) => {
  const b = parseBody(newCategorySchema, req);
  res.status(201).json(toCategory(await svc.createCategory(getActor(res), {
    name: b.nombre, code: b.codigo,
    ...(b.activa !== undefined ? { active: b.activa } : {}),
    ...(b.orden !== undefined ? { order: b.orden } : {}),
    ...(b.descripcion !== undefined ? { description: b.descripcion } : {}),
    ...(b.precioReferencialCentavos !== undefined ? { referencePriceCents: b.precioReferencialCentavos } : {}),
    ...(b.duracionReferencialMinutos !== undefined ? { referenceDurationMinutes: b.duracionReferencialMinutos } : {}),
  })));
};
export const updateCategoryController: Catalog = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(categoryChangeSchema, req);
  res.json(toCategory(await svc.updateCategory(getActor(res), id, {
    ...(b.nombre !== undefined ? { name: b.nombre } : {}),
    ...(b.activa !== undefined ? { active: b.activa } : {}),
    ...(b.orden !== undefined ? { order: b.orden } : {}),
    ...(b.descripcion !== undefined ? { description: b.descripcion } : {}),
    ...(b.precioReferencialCentavos !== undefined ? { referencePriceCents: b.precioReferencialCentavos } : {}),
    ...(b.duracionReferencialMinutos !== undefined ? { referenceDurationMinutes: b.duracionReferencialMinutos } : {}),
  })));
};
export const deleteCategoryController: Catalog = (svc) => async (req, res) => {
  await svc.deleteCategory(getActor(res), resourceId(req));
  res.status(204).end();
};

export const listAddonsAdminController: Catalog = (svc) => async (_req, res) => {
  res.json((await svc.listAddons(getActor(res))).map(toAddon));
};
export const getAddonAdminController: Catalog = (svc) => async (req, res) => {
  res.json(toAddon(await svc.getAddon(getActor(res), resourceId(req))));
};
export const createAddonController: Catalog = (svc) => async (req, res) => {
  const b = parseBody(addonSchema, req);
  res.status(201).json(toAddon(await svc.createAddon(getActor(res), b.nombre)));
};
export const updateAddonController: Catalog = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(addonSchema, req);
  res.json(toAddon(await svc.updateAddon(getActor(res), id, b.nombre)));
};
export const deleteAddonController: Catalog = (svc) => async (req, res) => {
  await svc.deleteAddon(getActor(res), resourceId(req));
  res.status(204).end();
};

export const auditLogController = (svc: AuditLogService): RequestHandler => async (req, res) => {
  const q = parseQuery(auditLogQuerySchema, req);
  const p = await svc.list(getActor(res), {
    ...(q.desde ? { from: q.desde } : {}), ...(q.hasta ? { to: q.hasta } : {}), ...(q.idAdministrador ? { adminId: q.idAdministrador } : {}),
    ...(q.accion ? { action: q.accion } : {}), ...(q.entidad ? { entity: q.entidad } : {}), ...(q.idEntidad ? { entityId: q.idEntidad } : {}),
    ...(q.orden ? { sort: 'createdAt' as const } : {}), ...(q.direccion ? { direction: q.direccion } : {}), ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({
    elementos: p.items.map((e) => ({
      idBitacora: e.entryId, idAdministrador: e.adminId, administrador: e.adminName, accion: e.action, entidad: e.entity, idEntidad: e.entityId,
      etiqueta: e.label,
      valorAnterior: e.previousValue, valorNuevo: e.newValue, motivo: e.reason, fecha: e.createdAt.toISOString(),
    })),
    pagina: p.page, limite: p.limit, total: p.total,
  });
};
