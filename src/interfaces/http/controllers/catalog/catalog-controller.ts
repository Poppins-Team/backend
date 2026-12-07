import type { RequestHandler } from 'express';
import type { CatalogService } from '../../../../application/catalog/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { comparisonQuerySchema, slotsQuerySchema, profileQuerySchema } from '../../schemas/catalog/catalog.schema.js';
import { parseQuery } from '../../validation.js';

/** `GET /catalogo/categorias` (público). */
export function categoriesController(catalog: CatalogService): RequestHandler {
  return async (_req, res) => {
    const items = await catalog.categories();
    res.json({
      elementos: items.map((c) => ({
        idCategoria: c.categoryId, nombre: c.name, descripcion: c.description, codigo: c.code,
        // La app móvil lee estos dos campos siempre: son número o null, nunca ausentes.
        precioReferencialCentavos: c.referencePriceCents, duracionReferencialMinutos: c.referenceDurationMinutes,
      })),
    });
  };
}

/** `GET /catalogo/servicios-adicionales` (público). */
export function addonsController(catalog: CatalogService): RequestHandler {
  return async (_req, res) => {
    res.json({ elementos: (await catalog.addons()).map((a) => ({ idServicioAdicional: a.addonId, nombre: a.name })) });
  };
}

/** `GET /hogar/empresas`: la comparación (RF-02). */
export function compareController(catalog: CatalogService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(comparisonQuerySchema, req);
    const page = await catalog.compare(getActor(res).profileId, {
      categoryId: q.categoria, addressId: q.id_direccion,
      ...(q.fecha_desde ? { from: q.fecha_desde } : {}), ...(q.fecha_hasta ? { to: q.fecha_hasta } : {}),
      ...(q.precio_max !== undefined ? { maxPriceCents: q.precio_max } : {}),
      ...(q.calificacion_min !== undefined ? { minRating: q.calificacion_min } : {}),
      onlyAvailable: q.solo_disponibles === 'true', sort: q.orden ?? 'recomendado',
      ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });
    res.json({
      elementos: page.items.map((c) => ({
        idEmpresa: c.companyId, nombreComercial: c.tradeName, descripcion: c.description, logoUrl: c.logoUrl,
        precioCentavos: c.priceCents, duracionMinutos: c.durationMinutes, calificacion: c.rating, totalResenas: c.reviewCount,
        tieneCupos: c.hasAvailability, proximoCupo: c.nextSlotAt?.toISOString() ?? null,
      })),
      pagina: page.page, limite: page.limit, total: page.total,
    });
  };
}

/** `GET /hogar/empresas/destacadas`: hasta 6 empresas para la pantalla de inicio (DC-15). */
export function featuredController(catalog: CatalogService): RequestHandler {
  return async (_req, res) => {
    res.json({
      elementos: (await catalog.featured()).map((c) => ({
        idEmpresa: c.companyId, nombreComercial: c.tradeName, descripcion: c.description, logoUrl: c.logoUrl,
        calificacion: c.rating, totalResenas: c.reviewCount, precioDesdeCentavos: c.fromPriceCents,
      })),
    });
  };
}

/** `GET /hogar/empresas/:id`: la ficha (RF-03). */
export function companyProfileController(catalog: CatalogService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(profileQuerySchema, req);
    const { profile: p, reviews } = await catalog.companyProfile(resourceId(req), {
      ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });
    res.json({
      idEmpresa: p.companyId, nombreComercial: p.tradeName, descripcion: p.description, logoUrl: p.logoUrl,
      calificacion: p.rating, totalResenas: p.reviewCount,
      servicios: p.services.map((s) => ({ idCategoria: s.categoryId, categoria: s.categoryName, descripcion: s.description, precioCentavos: s.priceCents, duracionMinutos: s.durationMinutes })),
      adicionales: p.addons.map((a) => ({ idServicioAdicional: a.addonId, nombre: a.name, precioCentavos: a.priceCents })),
      zonas: p.zones.map((z) => ({ zona: z.zone, provincia: z.province })),
      distribucionCalificaciones: p.ratingDistribution,
      resenas: {
        elementos: reviews.items.map((r) => ({ idResena: r.reviewId, calificacion: r.rating, comentario: r.comment, etiquetas: r.tags, fecha: r.createdAt.toISOString() })),
        pagina: reviews.page, limite: reviews.limit, total: reviews.total,
      },
    });
  };
}

/** `GET /hogar/empresas/:id/cupos`. */
export function freeSlotsController(catalog: CatalogService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(slotsQuerySchema, req);
    const slots = await catalog.freeSlots(resourceId(req), q.categoria, q.desde, q.hasta);
    res.json({ elementos: slots.map((s) => ({ idCupo: s.slotId, inicio: s.startsAt.toISOString(), fin: s.endsAt.toISOString(), capacidadLibre: s.freeCapacity })) });
  };
}
